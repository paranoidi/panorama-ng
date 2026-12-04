import { loadOptions } from './_share/options.js';
import { matchDomainRule, sameName } from './_share/utils.js';

window.backgroundState = {
  openingView: false,
  openingBackup: false,
};

/** Modulo in javascript does not behave like modulo in mathematics when x is negative.
 * Following code is based from this:
 * https://stackoverflow.com/questions/4467539/javascript-modulo-gives-a-negative-result-for-negative-numbers */
function mod(x, n) {
  return (((x % n) + n) % n);
}

function addRefreshMenuItem() {
  browser.menus.remove('refresh-groups');
  browser.menus.remove('refresh-spacer');
  browser.menus.create({
    id: 'refresh-spacer',
    type: 'separator',
    parentId: 'send-tab',
    contexts: ['tab'],
  });
  browser.menus.create({
    id: 'refresh-groups',
    title: browser.i18n.getMessage('refreshGroups'),
    parentId: 'send-tab',
    contexts: ['tab'],
  });
}

async function createMenuList() {
  const windowId = (await browser.windows.getCurrent()).id;
  // unset on a window that hasn't been initialised yet
  const groups = (await browser.sessions.getWindowValue(windowId, 'groups')) || [];
  browser.menus.removeAll();

  browser.menus.create({
    id: 'send-tab',
    title: browser.i18n.getMessage('sendTab'),
    contexts: ['tab'],
  });

  groups.forEach((group) => {
    browser.menus.create({
      id: group.id.toString(),
      title: `${group.id}: ${group.name}`,
      parentId: 'send-tab',
      contexts: ['tab'],
    });
  });
  addRefreshMenuItem();
}

function changeMenu(message) {
  switch (message.action) {
    case 'createMenuItem':
      browser.menus.create({
        id: message.groupId,
        title: `${message.groupId}: ${message.groupName}`,
        parentId: 'send-tab',
        contexts: ['tab'],
      });
      addRefreshMenuItem(); // move refresh menu to end
      break;
    case 'removeMenuItem':
      browser.menus.remove(message.groupId);
      break;
    case 'updateMenuItem':
      browser.menus.update(message.groupId, { title: `${message.groupId}: ${message.groupName}` });
      break;
    default:
      break;
  }
}

browser.runtime.onMessage.addListener(changeMenu);

/** Set extension icon tooltip and numGroups to icon * */
async function setActionTitle(windowId, activeGroup = null) {
  let name;
  const groups = await browser.sessions.getWindowValue(windowId, 'groups') || [];

  if (activeGroup === null) {
    activeGroup = await browser.sessions.getWindowValue(windowId, 'activeGroup');
  }

  groups.forEach((group) => {
    if (group.id === activeGroup) {
      name = group.name;
    }
  });
  browser.browserAction.setTitle({ title: `Active Group: ${name}`, windowId });
  browser.browserAction.setBadgeText({ text: String(groups.length), windowId });
  browser.browserAction.setBadgeBackgroundColor({ color: '#666666' });
}

async function toggleVisibleTabs(activeGroup, noTabSelected, windowId) {
  // Show and hide the appropriate tabs
  const tabs = await browser.tabs.query(windowId ? { windowId } : { currentWindow: true });

  const showTabIds = [];
  const hideTabIds = [];
  const showTabs = [];

  await Promise.all(tabs.map(async (tab) => {
    try {
      const groupId = await browser.sessions.getTabValue(tab.id, 'groupId');

      if (groupId !== activeGroup) {
        hideTabIds.push(tab.id);
      } else {
        showTabIds.push(tab.id);
        showTabs.push(tab);
      }
    } catch {
      // The tab has probably been closed, this should be safe to ignore
    }
  }));

  if (noTabSelected) {
    if (showTabs.length === 0) {
      // empty group: give it a tab (tabCreated puts it in the active group),
      // otherwise the old group's active tab can't be hidden
      await browser.tabs.create(windowId ? { windowId } : {});
    } else {
      showTabs.sort((tabA, tabB) => tabB.lastAccessed - tabA.lastAccessed);
      await browser.tabs.update(showTabs[0].id, { active: true });
    }
  }

  await browser.tabs.hide(hideTabIds);
  await browser.tabs.show(showTabIds);

  if (activeGroup >= 0) {
    // the window whose tabs were just toggled, not whichever was last focused
    await setActionTitle(tabs[0].windowId, activeGroup);
  }
}

async function moveTab(tabId, groupId) {
  const windowId = (await browser.windows.getCurrent()).id;
  await browser.sessions.setTabValue(tabId, 'groupId', parseInt(groupId, 10));

  const toIndex = -1;
  await browser.tabs.move(tabId, { index: toIndex });

  const activeGroup = (await browser.sessions.getWindowValue(windowId, 'activeGroup'));
  await toggleVisibleTabs(activeGroup);
}

async function menuClicked(info, tab) {
  switch (info.menuItemId) {
    case 'refresh-groups': {
      browser.menus.removeAll();
      createMenuList();
      break;
    }
    default: {
      // see if we're sending multiple tabs
      // every window has a highlighted/active tab, so scope queries to this one
      const { windowId } = tab;
      const tabs = await browser.tabs.query({ highlighted: true, windowId });
      // if you select multiple tabs, your active tab is selected as well
      // and needs to be filtered out
      if (tabs.length > 1) {
        const activeTabId = (await browser.tabs.query({ active: true, windowId }))[0].id;
        tabs.forEach((tempTab) => {
          const tabId = tempTab.id;
          if (tabId !== activeTabId) {
            moveTab(tabId, info.menuItemId);
          }
        });
      } else {
      // otherwise just use the tab where the menu was clicked from
      // if you don't do multiselect, but just right click, the tab isn't actually highlighted
        const activeTabId = (await browser.tabs.query({ active: true, windowId }))[0].id;
        if (activeTabId === tab.id) {
          const visibleTabs = (await browser.tabs.query({ hidden: false, windowId }));

          // find position of active tab among visible tabs
          let tabIndex = 0;
          visibleTabs.forEach((visibleTab, index) => {
            if (visibleTab.id === tab.id) {
              tabIndex = parseInt(index, 10);
            }
          });

          // find neighboring tab and make it the active tab
          let newActiveTab = tab;
          if (visibleTabs[tabIndex - 1] !== undefined) {
            newActiveTab = visibleTabs[tabIndex - 1];
          } else if (visibleTabs[tabIndex + 1] !== undefined) {
            newActiveTab = visibleTabs[tabIndex + 1];
          }
          await browser.tabs.update(newActiveTab.id, { active: true });
        }

        moveTab(tab.id, info.menuItemId);
      }
    }
  }
}

browser.menus.onClicked.addListener(menuClicked);

/** Shift current active group by offset */
async function changeActiveGroupBy(offset) {
  const windowId = (await browser.windows.getCurrent()).id;
  const groups = await browser.sessions.getWindowValue(windowId, 'groups');

  let activeGroup = (await browser.sessions.getWindowValue(windowId, 'activeGroup'));
  const activeIndex = groups.findIndex((group) => group.id === activeGroup);
  const newIndex = activeIndex + offset;

  activeGroup = groups[mod(newIndex, groups.length)].id;
  await browser.sessions.setWindowValue(windowId, 'activeGroup', activeGroup);

  await toggleVisibleTabs(activeGroup, true);
}

async function triggerCommand(command) {
  const options = await loadOptions();

  if (options.shortcut[command].disabled) {
    // Doesn't execute disabled command
    return;
  }
  if (command === 'activate-next-group') {
    await changeActiveGroupBy(1);
  } else if (command === 'activate-previous-group') {
    await changeActiveGroupBy(-1);
  }
}

/** Open the Panorama View tab, or return to the last open tab if Panorama View is currently open */
async function toggleView() {
  const extTabs = await browser.tabs.query({ url: browser.runtime.getURL('view.html'), currentWindow: true });
  if (extTabs.length > 0) {
    const currentTab = (await browser.tabs.query({ active: true, currentWindow: true }))[0];
    // switch to last accessed tab in window
    if (extTabs[0].id === currentTab.id) {
      const tabs = await browser.tabs.query({ currentWindow: true });
      tabs.sort((tabA, tabB) => tabB.lastAccessed - tabA.lastAccessed);

      // skip first tab which will be the panorama view
      if (tabs.length > 1) {
        await browser.tabs.update(tabs[1].id, { active: true });
      }

      // switch to Panorama View tab
    } else {
      await browser.tabs.update(extTabs[0].id, { active: true });
    }
  } else { // if there is no Panorama View tab, make one
    window.backgroundState.openingView = true;
    await browser.tabs.create({ url: '/view.html', active: true });
  }
}

// group list writers run one at a time, so they don't overwrite each other's changes
let groupsQueue = Promise.resolve();

/** Make every tab reachable: tabs without a group join the active group, and groups
 * that tabs still refer to but the window has lost are recreated, keeping the grouping */
async function salvageTabs(windowId) {
  const groups = await browser.sessions.getWindowValue(windowId, 'groups') || [];
  const activeGroup = await browser.sessions.getWindowValue(windowId, 'activeGroup');
  // the window's first group is still being created
  if (activeGroup === undefined) return;

  const groupless = [];
  const lost = new Set();
  const tabs = await browser.tabs.query({ windowId });
  await Promise.all(tabs.map(async (tab) => {
    try {
      const groupId = await browser.sessions.getTabValue(tab.id, 'groupId');
      if (groupId === -1 || groups.some((group) => group.id === groupId)) return;
      // pinned tabs belong to no group, their id alone is no reason to bring one back
      if (tab.pinned || !Number.isInteger(groupId)) {
        groupless.push(tab.id);
      } else {
        lost.add(groupId);
      }
    } catch {
      // The tab has probably been closed, this should be safe to ignore
    }
  }));

  const recovered = [...lost].sort((a, b) => a - b).map((id, i) => ({
    id,
    name: browser.i18n.getMessage('recoveredGroupName', String(id)),
    containerId: 'firefox-default',
    // ponytail: 5x5 grid, starts over the first ones after that; tiling lays them out anyway
    rect: {
      x: (i % 5) / 5, y: (Math.floor(i / 5) % 5) / 5, w: 0.2, h: 0.2,
    },
    lastMoved: Date.now(),
  }));
  const allGroups = [...groups, ...recovered];
  if (allGroups.length === 0) return;

  if (recovered.length > 0) {
    console.log(`Recovering ${recovered.length} lost groups in window ${windowId}`);
    await browser.sessions.setWindowValue(windowId, 'groups', allGroups);
    // new groups must not reuse a recovered id
    const groupIndex = await browser.sessions.getWindowValue(windowId, 'groupIndex') || 0;
    const nextIndex = Math.max(groupIndex, ...allGroups.map((group) => group.id + 1));
    await browser.sessions.setWindowValue(windowId, 'groupIndex', nextIndex);
  }

  const target = allGroups.some((group) => group.id === activeGroup)
    ? activeGroup : allGroups[0].id;
  if (target !== activeGroup) {
    await browser.sessions.setWindowValue(windowId, 'activeGroup', target);
  }
  await Promise.all(groupless.map(
    (tabId) => browser.sessions.setTabValue(tabId, 'groupId', target).catch(() => {}),
  ));
}

/** Re-apply shown/hidden tabs from the window's state.
 * Restoring a session (e.g. History > Restore Previous Session) brings tabs back with
 * their old hidden flags and often selects a pinned tab, which tabActivated ignores,
 * leaving every grouped tab hidden. */
async function syncWindow(windowId) {
  groupsQueue = groupsQueue.then(() => salvageTabs(windowId)).catch(console.error);
  await groupsQueue;
  const [tab] = await browser.tabs.query({ active: true, windowId });
  let group = tab.pinned ? undefined : await browser.sessions.getTabValue(tab.id, 'groupId');
  if (group === undefined) {
    group = await browser.sessions.getWindowValue(windowId, 'activeGroup');
  }
  await toggleVisibleTabs(group, false, windowId);
  // an open view still holds the pre-restore groups and would save them over the restored ones
  browser.runtime.sendMessage({ action: 'windowRestored' }).catch(() => {});
  // restored window brings its own groups; menu was built from the pre-restore ones
  await createMenuList();
}

const syncTimers = {};
/** Restored tabs arrive in a burst; sync once after it settles */
function scheduleSync(windowId) {
  clearTimeout(syncTimers[windowId]);
  syncTimers[windowId] = setTimeout(() => syncWindow(windowId).catch(console.error), 500);
}

/** Get a new UID for a group */
async function newGroupUid(windowId) {
  const groupIndex = await browser.sessions.getWindowValue(windowId, 'groupIndex');

  const uid = groupIndex || 0;
  const newGroupIndex = uid + 1;

  await browser.sessions.setWindowValue(windowId, 'groupIndex', newGroupIndex);

  return uid;
}

/** Create the first group in a window
 * This handles new windows and, during installation, existing windows
 * that do not yet have a group */
async function createGroupInWindow(browserWindow) {
  if (window.backgroundState.openingBackup) {
    console.log('Skipping creation of groups since we are opening backup');
    return;
  }

  const groupId = await newGroupUid(browserWindow.id);

  const groups = [{
    id: groupId,
    name: `${groupId}: ${browser.i18n.getMessage('defaultGroupName')}`,
    containerId: 'firefox-default',
    rect: {
      x: 0, y: 0, w: 0.5, h: 0.5,
    },
    lastMoved: (new Date()).getTime(),
  }];

  await browser.sessions.setWindowValue(browserWindow.id, 'groups', groups);
  await browser.sessions.setWindowValue(browserWindow.id, 'activeGroup', groupId);
}
/** Checks that group is missing before creating new one in window
 * This makes sure existing/restored windows are not reinitialized.
 * For example, windows that are restored by user (e.g. Ctrl+Shift+N) will
 * trigger the onCreated event but still have the existing group data.
 */
async function ensureGroupInWindow(browserWindow) {
  const groups = await browser.sessions.getWindowValue(browserWindow.id, 'groups');

  if (!groups || !groups.length) {
    console.log(`No groups found for window ${browserWindow.id}!`);
    await createGroupInWindow(browserWindow);
    // a view open in this window (last group was closed) doesn't know the new group
    browser.runtime.sendMessage({ action: 'groupsChanged' }).catch(() => {});
  } else if (await browser.sessions.getWindowValue(browserWindow.id, 'activeGroup') === undefined) {
    // group created by the view after the last one was closed
    await browser.sessions.setWindowValue(browserWindow.id, 'activeGroup', groups[0].id);
  }
  // restored windows keep their groups; show their real name and count
  await setActionTitle(browserWindow.id);
}

const pendingWindows = new Map();
/** Startup and windows.onCreated can both ask for the same window; share one run
 * so they don't each create a first group */
function createGroupInWindowIfMissing(browserWindow) {
  const { id } = browserWindow;
  if (!pendingWindows.has(id)) {
    const run = ensureGroupInWindow(browserWindow).finally(() => pendingWindows.delete(id));
    pendingWindows.set(id, run);
  }
  return pendingWindows.get(id);
}

/** Callback function which will be called whenever a tab is opened */
async function tabCreated(tab) {
  if (window.backgroundState.openingBackup) {
    return;
  }

  if (!window.backgroundState.openingView) {
    // Normal case: everything except the Panorama View tab
    // If the tab does not have a group, set its group to the current group
    const tabGroupId = await browser.sessions.getTabValue(tab.id, 'groupId');
    if (tabGroupId === undefined) {
      let activeGroup = await browser.sessions.getWindowValue(tab.windowId, 'activeGroup');
      if (activeGroup === undefined) {
        // a new window's first tab gets here before the window has its first group
        await createGroupInWindowIfMissing({ id: tab.windowId });
        activeGroup = await browser.sessions.getWindowValue(tab.windowId, 'activeGroup');
      }

      await browser.sessions.setTabValue(tab.id, 'groupId', activeGroup);
    } else {
      // tab already has a group: it's being restored (session restore, undo close)
      scheduleSync(tab.windowId);
    }
  } else {
    // Opening the Panorama View tab
    // Make sure it's in the special group
    window.backgroundState.openingView = false;
    await browser.sessions.setTabValue(tab.id, 'groupId', -1);
  }
}

async function tabAttached(tabId, attachInfo) { // eslint-disable-line no-unused-vars
  const tab = await browser.tabs.get(tabId);
  await tabCreated(tab);
}

async function tabDetached(tabId, detachInfo) { // eslint-disable-line no-unused-vars
  await browser.sessions.removeTabValue(tabId, 'groupId');
}

/** Callback function which will be called whenever the user switches tabs.
 * This callback needed for properly switch between groups, when current tab
 * is from another group (or is Panorama Tab Groups tab).
 */
async function tabActivated(activeInfo) {
  const tab = await browser.tabs.get(activeInfo.tabId);

  if (tab.pinned) {
    // pinned tabs belong to no group: re-show the window's active group, since
    // leaving the Panorama View tab (group -1) for a pinned one left it hidden
    const group = await browser.sessions.getWindowValue(tab.windowId, 'activeGroup');
    await toggleVisibleTabs(group, false, tab.windowId);
    return;
  }

  // Set the window's active group to the new active tab's group
  let activeGroup = await browser.sessions.getTabValue(activeInfo.tabId, 'groupId');

  if (activeGroup === undefined) {
    // newly-created tab that tabCreated() hasn't assigned yet; it will join
    // the window's active group, so keep that rather than storing undefined
    activeGroup = await browser.sessions.getWindowValue(tab.windowId, 'activeGroup');
  } else if (activeGroup !== -1) {
    // activated tab is not Panorama View tab
    await browser.sessions.setWindowValue(tab.windowId, 'activeGroup', activeGroup);
  }

  // the tab's own window, which isn't necessarily the focused one
  await toggleVisibleTabs(activeGroup, false, tab.windowId);
}

const MOVED_NOTIFICATION = 'tab-moved';
// ponytail: one notification at a time; the latest move replaces the previous one
let movedTab = null;
let movedTimer;

/** Tell the user where a background tab went, since it gets hidden immediately */
async function notifyTabMoved(tab, group) {
  movedTab = { tabId: tab.id, windowId: tab.windowId };
  await browser.notifications.create(MOVED_NOTIFICATION, {
    type: 'basic',
    iconUrl: browser.runtime.getURL('icons/logo/logo-48.png'),
    title: browser.i18n.getMessage('tabMovedTitle', group.name),
    message: browser.i18n.getMessage('tabMovedMessage'),
  });
  clearTimeout(movedTimer);
  movedTimer = setTimeout(() => browser.notifications.clear(MOVED_NOTIFICATION), 4500);
}

browser.notifications.onClicked.addListener(async (id) => {
  if (id !== MOVED_NOTIFICATION || !movedTab) return;
  browser.notifications.clear(MOVED_NOTIFICATION);
  await browser.windows.update(movedTab.windowId, { focused: true });
  // activating the tab switches to its group via tabActivated; tab may be closed by now
  await browser.tabs.update(movedTab.tabId, { active: true }).catch(() => {});
});

/** Move a tab to the group named by a matching domain rule */
async function applyDomainRules(tabId, changeInfo, tab, notify = false) {
  if (tab.pinned) return;
  let hostname;
  let pathname;
  try {
    ({ hostname, pathname } = new URL(changeInfo.url));
  } catch {
    return;
  }
  const groupName = matchDomainRule((await loadOptions()).domainRules, hostname, pathname);
  if (!groupName) return;

  const currentGroup = await browser.sessions.getTabValue(tabId, 'groupId');
  if (currentGroup === -1) return;

  const groups = await browser.sessions.getWindowValue(tab.windowId, 'groups');
  let group = groups.find((g) => sameName(g.name, groupName));
  if (!group) {
    const id = await newGroupUid(tab.windowId);
    // ponytail: placed top-left; the view's tiling/resize sorts out the layout
    group = {
      id,
      name: groupName,
      containerId: 'firefox-default',
      rect: {
        x: 0, y: 0, w: 0.2, h: 0.2,
      },
      lastMoved: Date.now(),
    };
    groups.push(group);
    await browser.sessions.setWindowValue(tab.windowId, 'groups', groups);
    changeMenu({ action: 'createMenuItem', groupId: id.toString(), groupName });
    // open view holds its own copy of the groups list; make it reload instead of overwriting ours
    browser.runtime.sendMessage({ action: 'groupsChanged' }).catch(() => {});
  }
  if (currentGroup === group.id) return;

  await browser.sessions.setTabValue(tabId, 'groupId', group.id);
  if (tab.active) {
    // can't hide the active tab, so follow it into its new group
    await browser.sessions.setWindowValue(tab.windowId, 'activeGroup', group.id);
  }
  const activeGroup = await browser.sessions.getWindowValue(tab.windowId, 'activeGroup');
  await toggleVisibleTabs(activeGroup, false, tab.windowId);
  if (notify && !tab.active && group.id !== activeGroup) {
    notifyTabMoved(tab, group).catch(console.error);
  }
}

/** Make sure each window has a group */
async function setupWindows() {
  const windows = await browser.windows.getAll({});
  // a window may close meanwhile; that must not stop the others or init
  await Promise.all(windows.map(
    (browserWindow) => createGroupInWindowIfMissing(browserWindow).catch(console.error),
  ));
}

async function salvageAllTabs() {
  const windows = await browser.windows.getAll({});
  // a window may close meanwhile; that must not stop the others or init
  await Promise.all(windows.map(({ id }) => salvageTabs(id).catch(console.error)));
}

async function init() {
  console.log('Initializing Panorama Tab View');

  // before setup, or windows and tabs opened during startup never get a group
  browser.windows.onCreated.addListener(createGroupInWindowIfMissing);
  browser.tabs.onCreated.addListener(tabCreated);

  await setupWindows();
  groupsQueue = groupsQueue.then(salvageAllTabs).catch(console.error);
  await groupsQueue;
  await createMenuList();

  console.log('Finished setup');

  browser.browserAction.onClicked.addListener(toggleView);
  browser.commands.onCommand.addListener(triggerCommand);
  browser.tabs.onAttached.addListener(tabAttached);
  browser.tabs.onDetached.addListener(tabDetached);
  browser.tabs.onActivated.addListener(tabActivated);
  // queued so two tabs loading the same new domain don't both create its group
  browser.tabs.onUpdated.addListener((...args) => {
    groupsQueue = groupsQueue
      .then(() => applyDomainRules(...args, true))
      .catch(console.error);
  }, { properties: ['url'] });
  // rule groups renamed in the view's rules dialog: rename the open ones in every window.
  // Queued, so it lands before the re-evaluation the saved rules trigger
  browser.runtime.onMessage.addListener((message) => {
    if (message.action !== 'renameGroups') return undefined;
    groupsQueue = groupsQueue.then(async () => {
      const windows = await browser.windows.getAll();
      await Promise.all(windows.map(async ({ id }) => {
        const groups = await browser.sessions.getWindowValue(id, 'groups');
        let changed = false;
        (groups || []).forEach((group) => {
          const rename = message.renames.find(([from]) => sameName(from, group.name));
          if (rename) {
            [, group.name] = rename;
            changed = true;
          }
        });
        if (changed) await browser.sessions.setWindowValue(id, 'groups', groups);
      }));
      await createMenuList();
      browser.runtime.sendMessage({ action: 'groupsChanged' }).catch(() => {});
    }).catch(console.error);
    return groupsQueue; // the dialog waits for this before saving the rules
  });
  // rules changed: re-evaluate every open tab against them right away
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || !changes.domainRules) return;
    groupsQueue = groupsQueue.then(async () => {
      const tabs = await browser.tabs.query({});
      // sequential, same reason as above
      await tabs.reduce(
        (prev, tab) => prev.then(() => applyDomainRules(tab.id, { url: tab.url }, tab)),
        Promise.resolve(),
      );
      // tabs may have moved between existing groups; refresh the open view
      browser.runtime.sendMessage({ action: 'groupsChanged' }).catch(() => {});
    }).catch(console.error);
  });
}

init();

/*
 * Handle upboarding
 */
function onRuntimeInstallNotification(details) {
  if (details.temporary) return;
  // Open new tab to the release notes after update
  if (details.reason === 'update') {
    browser.tabs.create({
      url: 'https://github.com/paranoidi/panorama-ng/releases',
    });
  }
}

browser.runtime.onInstalled.addListener(onRuntimeInstallNotification);
