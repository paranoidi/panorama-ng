import { getGroupId } from './tabs.js';
import {
  tabMoved, groupDragOver, outsideDrop, createDragIndicator, createNewGroupDrop,
} from './drag.js';
import {
  groupNodes, initGroupNodes, makeGroupNode, setRuleGroups,
  fillGroupNodes, insertTab, resizeGroups, raiseGroup, updateGroupFit, relayout,
} from './groupNodes.js';
import {
  initTabNodes, makeTabNode, updateTabNode, setActiveTabNode, setSearchQuery,
  setActiveTabNodeById, getActiveTabId, deleteTabNode, updateThumbnail, updateFavicon,
} from './tabNodes.js';
import * as groups from './groups.js';
import { loadOptions } from '../_share/options.js';
import { newElement, groupColor, GROUP_COLORS } from '../_share/utils.js';

const view = {
  windowId: -1,
  tabId: -1,
  groupsNode: null,
  dragIndicator: null,
  // intervalId: null,
  tabs: {},
};

let pendingReload = false;

function queueReload() {
  if (document.hidden) {
    pendingReload = true;
  } else {
    window.location.reload();
  }
}

// Tiling functionality
// Toggle tiling on or off
async function setLayoutMode(mode) {
  const windowId = (await browser.windows.getCurrent()).id;
  // body.tiling colours the tiling button and drops move/resize cursors
  document.body.classList.toggle('tiling', mode === 'tiling');
  await browser.sessions.setWindowValue(windowId, 'layoutMode', mode);
  relayout();
}

async function captureThumbnail(tab) {
  const tabId = tab.id;

  const cachedThumbnail = await browser.sessions.getTabValue(tabId, 'thumbnail');

  // Only capture a new thumbnail if there's no cached one,
  // the cached one doesn't have a capturedTime,
  // or the tab was accessed since the cache was made
  if (!cachedThumbnail || !cachedThumbnail.capturedTime
    || cachedThumbnail.capturedTime < tab.lastAccessed) {
    const data = await browser.tabs.captureTab(tabId, { format: 'jpeg', quality: 25 });
    const img = new Image();

    img.onload = async function f() {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');

      canvas.width = 500;
      canvas.height = canvas.width * (this.height / this.width);

      // ctx.imageSmoothingEnabled = true;
      // ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this, 0, 0, canvas.width, canvas.height);

      const thumbnail = canvas.toDataURL('image/jpeg', 0.7);

      updateThumbnail(tabId, thumbnail);
      browser.sessions.setTabValue(tabId, 'thumbnail', {
        thumbnail,
        capturedTime: Date.now(),
      });
    };

    img.src = data;
  }
}

async function captureThumbnails() {
  const tabs = await browser.tabs.query({ currentWindow: true, discarded: false });

  // one at a time to lessen strain on browser; forEach(async) ran them all at once
  await tabs.reduce(
    (prev, tab) => prev.then(() => captureThumbnail(tab)).catch(console.error),
    Promise.resolve(),
  );
}

async function createGroup(x = 75, y = 75) {
  const group = await groups.create();

  group.rect.x = (x - 75) / window.innerWidth;
  group.rect.y = (y - 75) / window.innerHeight;
  group.rect.w = 150 / window.innerWidth;
  group.rect.h = 150 / window.innerHeight;

  const groupElement = makeGroupNode(group);

  view.groupsNode.appendChild(groupElement);

  relayout();

  groupElement.scrollIntoView({ behavior: 'smooth' });
}

function clearSearch() {
  const input = document.getElementById('tab-search');
  if (input.value) {
    input.value = '';
    setSearchQuery('');
  }
}

function keyInput(e) {
  // text fields (group rename) own their keys; only the search box drives tab navigation
  if (e.target.matches('input, textarea') && e.target.id !== 'tab-search') return;

  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    // group tabs in display order, wrapping across groups; pinned tabs live outside #groups
    const tabIds = [...view.groupsNode.querySelectorAll('.tab')].map((node) => Number(node.getAttribute('tabId')));
    if (tabIds.length === 0) return;
    const i = tabIds.indexOf(getActiveTabId()); // -1 (no grouped tab) starts from the first tab
    const step = e.key === 'ArrowRight' ? 1 : -1;
    setActiveTabNodeById(tabIds[i < 0 ? 0 : (i + step + tabIds.length) % tabIds.length]);
  } else if (e.key === 'Enter') {
    browser.tabs.update(getActiveTabId(), { active: true });
  } else if (e.key === 'Escape') {
    clearSearch();
  }
}

async function tabCreated(tab) {
  if (view.windowId === tab.windowId) {
    makeTabNode(tab);
    updateTabNode(tab);
    updateFavicon(tab);

    // Wait for background script to assign this tab to a group
    const groupId = await getGroupId(tab.id);

    const group = groups.get(groupId);
    await insertTab(tab);
    updateGroupFit(group);
  }
}

function tabRemoved(tabId, removeInfo) {
  if (view.windowId === removeInfo.windowId && view.tabId !== tabId) {
    deleteTabNode(tabId);
    groups.forEach((group) => {
      updateGroupFit(group);
    });
  }
}

async function tabUpdated(tabId, changeInfo, tab) {
  updateTabNode(tab);
  updateFavicon(tab);

  if ('pinned' in changeInfo) {
    // FIXME for some reason the pinned tabs aren't updating reliably.
    // putting a temporary reload trigger in until someone can figure out why that's happening
    queueReload();

    fillGroupNodes();
    updateTabNode(tab);
  }
}

async function tabAttached(tabId, attachInfo) {
  if (view.windowId === attachInfo.newWindowId) {
    const tab = await browser.tabs.get(tabId);
    tabCreated(tab);
  }
}

function tabDetached(tabId, detachInfo) {
  if (view.windowId === detachInfo.oldWindowId) {
    console.log('delete node', tabId);
    deleteTabNode(tabId); // something really weird is happening here...
    groups.forEach((group) => {
      updateGroupFit(group);
    });
  }
}

// ponytail: double-clicking a group's empty area used to "close" it but always threw
// (string id lookup); dropped rather than fixed, a stray double-click shouldn't close tabs
function doubleClick(e) {
  if (e.target.id === 'groups') {
    createGroup(e.clientX, e.clientY);
  }
}

async function singleClick(e) {
  if (e.target.className === 'content transition') {
    const groupID = parseInt(e.target.getAttribute('groupid'), 10);
    raiseGroup(groupID);
  }
  e.stopPropagation();
}

/**
 * Initialize the Panorama View tab
 *
 * This displays all the groups and the tabs in them, and sets up listeners
 * to respond to user actions and react to changes
 */
async function initView() {
  // set locale specific titles
  document.getElementById('newGroup').title = browser.i18n.getMessage('newGroupButton');
  document.getElementById('settings').title = browser.i18n.getMessage('settingsButton');
  document.getElementById('tiling').title = browser.i18n.getMessage('tilingButton');
  document.getElementById('freeform').title = browser.i18n.getMessage('freeformButton');

  view.windowId = (await browser.windows.getCurrent()).id;
  view.tabId = (await browser.tabs.getCurrent()).id;
  view.groupsNode = document.getElementById('groups');

  view.groupsNode.appendChild(createDragIndicator());
  document.body.appendChild(createNewGroupDrop());

  await groups.init();

  // init Nodes
  await initTabNodes(view.tabId);
  await initGroupNodes(view.groupsNode);
  setRuleGroups((await loadOptions()).ruleGroups);

  // restore the window's saved layout (free-form if never chosen)
  const layoutMode = await browser.sessions.getWindowValue(view.windowId, 'layoutMode');
  document.body.classList.toggle('tiling', layoutMode === 'tiling');
  relayout();

  captureThumbnails();
  // view.intervalId = setInterval(captureThumbnails, 2000);

  // set all listeners

  // Listen for clicks on new group button
  document.getElementById('newGroup').addEventListener('click', () => createGroup(), false);

  // Listen for clicks on settings button
  document.getElementById('settings').addEventListener('click', () => {
    browser.runtime.openOptionsPage();
  }, false);

  document.getElementById('freeform').addEventListener('click', () => {
    setLayoutMode('freeform');
  }, false);

  // Listen for tiling toggle
  document.getElementById('tiling').addEventListener('click', () => {
    setLayoutMode('tiling');
  }, false);

  // Domain -> group rules editor: groups (name + colour) are defined first, rules pick one;
  // rule order is match priority and is changed by dragging the ☰ handle
  const rulesDialog = document.getElementById('domainRulesDialog');
  const groupsBody = document.querySelector('#ruleGroupsTable tbody');
  const rulesBody = document.querySelector('#domainRulesTable tbody');
  const i18n = (key) => browser.i18n.getMessage(key);
  document.getElementById('domainRulesButton').title = i18n('domainRulesButton');
  document.getElementById('domainRulesHelp').textContent = i18n('domainRulesHelp');
  rulesDialog.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = i18n(el.dataset.i18n); });

  const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
  const readGroups = () => [...groupsBody.querySelectorAll('tr[data-name]')]
    .map((row) => ({ name: row.dataset.name, color: row.querySelector('.group-color').value }));
  const iconButton = (title, content) => newElement('button', { type: 'button', title: i18n(title), content });

  // tint group and rule rows with their group's colour
  const paint = () => {
    const list = readGroups();
    groupsBody.querySelectorAll('tr[data-name]').forEach((row) => {
      row.style.backgroundColor = groupColor(list, row.dataset.name) || '';
    });
    rulesBody.querySelectorAll('tr.rule').forEach((row) => {
      row.style.backgroundColor = groupColor(list, row.querySelector('.rule-group').value) || '';
    });
  };

  const fillGroupSelect = (select, value = select.value) => {
    const options = readGroups().map(({ name }) => newElement('option', { value: name, content: name }));
    select.replaceChildren(...options);
    if (value) select.value = value;
  };
  const refreshGroupSelects = () => rulesBody.querySelectorAll('.rule-group').forEach((s) => fillGroupSelect(s));

  const groupRow = ({ name, color = '' }) => {
    const colorSelect = newElement('select', { class: 'group-color' }, [
      newElement('option', { value: '', content: i18n('domainRulesNoColor') }),
      ...Object.entries(GROUP_COLORS).map(([key, rgba]) => newElement('option', {
        value: key, content: i18n(`groupColor_${key}`), style: `background-color: ${rgba}`,
      })),
    ]);
    colorSelect.value = color in GROUP_COLORS ? color : '';
    colorSelect.addEventListener('change', paint);
    const del = iconButton('domainRulesDelete', '🗑');
    const nameInput = newElement('input', {});
    nameInput.value = name;
    // data-original: the name before this edit, to rename the open groups on save
    const row = newElement('tr', { data_name: name, data_original: name }, [
      newElement('td', {}, [nameInput]),
      newElement('td', {}, [colorSelect]),
      newElement('td', {}, [del]),
    ]);
    // rename: rules using the old name follow; empty or taken names are refused
    nameInput.addEventListener('change', () => {
      const oldName = row.dataset.name;
      const newName = nameInput.value.trim();
      const taken = readGroups().some((g) => g.name !== oldName && sameName(g.name, newName));
      if (!newName || taken) {
        nameInput.value = oldName;
        return;
      }
      nameInput.value = newName;
      row.dataset.name = newName;
      rulesBody.querySelectorAll('.rule-group').forEach((select) => {
        fillGroupSelect(select, select.value === oldName ? newName : select.value);
      });
      paint();
    });
    nameInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault(); // commit the rename instead of saving and closing the dialog
      nameInput.blur();
    });
    // its rules go too; Cancel brings both back
    del.addEventListener('click', () => {
      row.remove();
      rulesBody.querySelectorAll('tr.rule').forEach((r) => {
        if (r.querySelector('.rule-group').value === row.dataset.name) r.remove();
      });
      refreshGroupSelects();
      paint();
    });
    return row;
  };

  const groupAddRow = () => {
    const input = newElement('input', { placeholder: 'reddit' });
    const add = iconButton('domainRulesAdd', '＋');
    const row = newElement('tr', {}, [
      newElement('td', {}, [input]), newElement('td', {}), newElement('td', {}, [add]),
    ]);
    const addGroup = () => {
      const name = input.value.trim();
      if (!name || readGroups().some((g) => sameName(g.name, name))) return;
      row.before(groupRow({ name }));
      input.value = '';
      refreshGroupSelects();
      paint();
      input.focus();
    };
    add.addEventListener('click', addGroup);
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault(); // Enter would submit the form, i.e. save and close
      addGroup();
    });
    return row;
  };

  let draggedRule = null;

  // Rule row: pattern, group dropdown, Delete (trailing row: Add) button, drag handle
  const ruleRow = ({ pattern = '', group = '' } = {}, isNew = false) => {
    const input = newElement('input', { class: 'rule-pattern', placeholder: '*.reddit.com' });
    input.value = pattern;
    const select = newElement('select', { class: 'rule-group' });
    fillGroupSelect(select, group);
    select.addEventListener('change', paint);
    const button = iconButton(isNew ? 'domainRulesAdd' : 'domainRulesDelete', isNew ? '＋' : '🗑');
    const handle = isNew
      ? newElement('td', {})
      : newElement('td', { class: 'rule-handle', title: i18n('domainRulesDrag'), content: '☰' });
    const row = newElement('tr', { class: isNew ? 'rule-new' : 'rule' }, [
      newElement('td', {}, [input]),
      newElement('td', {}, [select]),
      newElement('td', {}, [button]),
      handle,
    ]);
    if (!isNew) {
      // only draggable from the handle, so the input keeps text selection
      handle.addEventListener('mousedown', () => { row.draggable = true; });
      handle.addEventListener('mouseup', () => { row.draggable = false; });
      row.addEventListener('dragstart', (e) => {
        draggedRule = row;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', '');
        row.classList.add('dragging');
      });
      row.addEventListener('dragend', () => {
        draggedRule = null;
        row.draggable = false;
        row.classList.remove('dragging');
      });
    }
    button.addEventListener('click', () => {
      if (!isNew) {
        row.remove();
        return;
      }
      if (!input.value.trim() || !select.value) return;
      row.before(ruleRow({ pattern: input.value, group: select.value }));
      input.value = '';
      input.focus();
      paint();
    });
    return row;
  };

  rulesBody.addEventListener('dragover', (e) => {
    if (!draggedRule) return;
    e.preventDefault();
    const target = e.target.closest('tr.rule');
    if (!target || target === draggedRule) return;
    const { top, height } = target.getBoundingClientRect();
    target[e.clientY < top + height / 2 ? 'before' : 'after'](draggedRule);
  });
  rulesBody.addEventListener('drop', (e) => { if (draggedRule) e.preventDefault(); });

  document.getElementById('domainRulesButton').addEventListener('click', async () => {
    const { domainRules, ruleGroups } = await loadOptions();
    // groups named only by rules (rules made before groups existed) join the group list
    const known = [...ruleGroups];
    const canonical = (name) => {
      const trimmed = name.trim();
      let found = known.find((g) => sameName(g.name, trimmed));
      if (!found) {
        found = { name: trimmed, color: '' };
        known.push(found);
      }
      return found.name;
    };
    const rules = domainRules
      .filter((rule) => rule.pattern && rule.group && rule.group.trim())
      .map((rule) => ({ pattern: rule.pattern, group: canonical(rule.group) }));
    groupsBody.replaceChildren(...known.map((g) => groupRow(g)), groupAddRow());
    rulesBody.replaceChildren(...rules.map((rule) => ruleRow(rule)), ruleRow({}, true));
    paint();
    rulesDialog.showModal();
  }, false);
  // Groups renamed in the dialog: rename same-named groups in every window, so rules keep
  // matching them instead of creating new ones
  const renameOpenGroups = async () => {
    const renames = new Map([...groupsBody.querySelectorAll('tr[data-name]')]
      .filter((row) => row.dataset.original !== row.dataset.name)
      .map((row) => [row.dataset.original.toLowerCase(), row.dataset.name]));
    if (!renames.size) return;
    // this window through the view's own copy, which would otherwise overwrite the change
    const own = [];
    groups.forEach((group) => {
      const newName = renames.get(group.name.toLowerCase());
      if (newName) own.push([group, newName]);
    });
    await Promise.all(own.map(async ([group, newName]) => {
      await groups.rename(group.id, newName);
      groupNodes[group.id].name.textContent = newName;
      groupNodes[group.id].input.value = newName;
    }));
    const windows = await browser.windows.getAll();
    await Promise.all(windows.filter(({ id }) => id !== view.windowId).map(async ({ id }) => {
      const list = await browser.sessions.getWindowValue(id, 'groups');
      if (!list) return;
      let changed = false;
      list.forEach((group) => {
        const newName = renames.get(group.name.toLowerCase());
        if (newName) {
          group.name = newName;
          changed = true;
        }
      });
      if (changed) await browser.sessions.setWindowValue(id, 'groups', list);
    }));
    // views open in other windows reload with the new names (this page doesn't get its own message)
    browser.runtime.sendMessage({ action: 'groupsChanged' }).catch(() => {});
  };

  rulesDialog.addEventListener('close', async () => {
    if (rulesDialog.returnValue !== 'save') return;
    // the trailing "new" row is saved too if filled in
    const domainRules = [...rulesBody.rows]
      .map((row) => ({
        pattern: row.querySelector('.rule-pattern').value.trim(),
        group: row.querySelector('.rule-group').value,
      }))
      .filter((rule) => rule.pattern && rule.group);
    const ruleGroups = readGroups();
    // renamed first, or re-applying the rules would create groups under the new names
    await renameOpenGroups().catch(console.error);
    browser.storage.sync.set({ ruleGroups, domainRules });
  });
  // keyInput's Enter handler would otherwise switch tabs while typing rules
  rulesDialog.addEventListener('keydown', (e) => e.stopPropagation());

  // Listen for search input
  document.getElementById('tab-search').addEventListener('input', (e) => setSearchQuery(e.target.value));

  // Listen for middle clicks in background to open new group
  document.getElementById('groups').addEventListener('auxclick', async (event) => {
    event.preventDefault();
    event.stopPropagation();

    if (event.target !== document.getElementById('groups')) return; // ignore middle clicks in foreground
    if (event.button !== 1) return; // middle mouse

    createGroup(event.clientX, event.clientY);
  }, false);

  document.addEventListener('visibilitychange', () => {
    // leaving the view (clicked tab, Enter, tab switch) ends the search
    if (document.hidden) {
      clearSearch();
    } else {
      if (pendingReload) {
        window.location.reload();
      }

      setActiveTabNode(view.tabId);
      captureThumbnails();
    }
  }, false);

  window.addEventListener('resize', resizeGroups);
  document.addEventListener('keydown', keyInput);

  // Listen for tabs being added/removed/switched/etc. and update appropriately
  browser.tabs.onCreated.addListener(tabCreated);
  browser.tabs.onRemoved.addListener(tabRemoved);
  browser.tabs.onUpdated.addListener(tabUpdated, {
    // This page doesn't care about tabs in other windows
    windowId: view.windowId,
    // We don't want to listen for every property because that includes
    // the hidden state changing which generates a ton of events
    // every time the active group changes
    properties: [
      'discarded',
      'favIconUrl',
      'pinned',
      'title',
      'status',
    ],
  });
  browser.tabs.onMoved.addListener(tabMoved);
  browser.runtime.onMessage.addListener((message) => {
    if (message.action === 'groupsChanged') queueReload();
    if (message.action === 'windowRestored') {
      groups.isStale().then((stale) => { if (stale) queueReload(); });
    }
  });
  browser.tabs.onAttached.addListener(tabAttached);
  browser.tabs.onDetached.addListener(tabDetached);

  view.groupsNode.addEventListener('dragover', groupDragOver, false);
  view.groupsNode.addEventListener('drop', outsideDrop, false);
  view.groupsNode.addEventListener('dblclick', doubleClick, false);
  view.groupsNode.addEventListener('click', singleClick, false);
}

function replaceClass(prefix, value) {
  const { classList } = document.getElementsByTagName('body')[0];
  classList.forEach((classObject) => {
    if (classObject.startsWith(`${prefix}-`)) {
      classList.remove(classObject);
    }
  });
  classList.add(`${prefix}-${value}`);
}

function setTheme(theme) {
  replaceClass('theme', theme);
  // mirrored for theme.js, which applies it before first paint on the next load
  try {
    localStorage.setItem('theme', theme);
  } catch {
    // no storage: next load just shows the default theme until settings load
  }
}

function setToolbarPosition(position) {
  replaceClass('toolbar', position);
}

// Load settings
browser.storage.sync.get({
  useDarkTheme: false,
  theme: 'light',
  toolbarPosition: 'top',
}).then((options) => {
  /*
     * Migrate legacy theme setting
     * @deprecate should be removed in v1.0.0
     */
  if (options.useDarkTheme) {
    options.theme = 'dark';
    browser.storage.sync.set({
      useDarkTheme: null,
      theme: 'dark',
    });
  }
  setTheme(options.theme);
  setToolbarPosition(options.toolbarPosition);

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync') {
      if (changes.theme) {
        setTheme(changes.theme.newValue);
      }
      if (changes.toolbarPosition) {
        setToolbarPosition(changes.toolbarPosition.newValue);
      }
      if (changes.ruleGroups) {
        setRuleGroups(changes.ruleGroups.newValue || []);
      }
    }
  });

  initView();
});
