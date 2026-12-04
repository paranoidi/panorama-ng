import { getGroupId, forEachTab, getAllTabsInWindow } from './tabs.js';
import { groupDragOver, groupDrop } from './drag.js';
import * as groups from './groups.js';
import { newElement, getPluralForm, groupColor } from '../_share/utils.js';
import { tabNodes, getTabNode } from './tabNodes.js';

export const groupNodes = {};

let ruleGroups = []; // [{ name, color }] from the domain rules dialog

function tintGroupNode(node, name) {
  node.style.setProperty('--group-tint', groupColor(ruleGroups, name) || 'transparent');
}

/** Colour every group box after its same-named rule group */
export function setRuleGroups(list) {
  ruleGroups = list;
  // safe before initGroupNodes: there are no boxes yet, makeGroupNode tints them
  Object.values(groupNodes).forEach(({ group, name }) => {
    if (name) tintGroupNode(group, name.textContent);
  });
}

// primitive mutex to make sure the functions that deal
// with groups aren't stepping on each other's toes
let modifyingGroupContent = false;

function snapValue(a, b, dst) {
  if (a >= b - dst && a <= b + dst) {
    return b;
  }
  return a;
}

function getFit(param) {
  let a; let b; let ta; let
    tb;
  let pitch = 0; let
    w = 0;

  let area = 0;

  for (let i = 1; i <= 40; i += 1) {
    a = Math.min(param.width / i, param.maxWidth);
    b = a * param.ratio;

    if (a < param.minWidth) { break; } // a bit janky

    ta = Math.floor((param.width + 1) / a);
    tb = Math.floor(param.height / b);

    if (ta * tb >= param.amount) {
      pitch = ta;
      w = a;
      area = a * b;
      break;
    }
  }

  // make groups with very few tabs prettier
  b = Math.min(param.height / 1, param.maxWidth * param.ratio);
  a = b / param.ratio;

  ta = Math.floor(param.width / a);
  tb = Math.floor(param.height / b);

  if (ta * tb >= param.amount && (a * b > area)) {
    pitch = ta;
    w = a;
  }
  // ----

  return { pitch, width: w, ratio: param.ratio };
}

export function updateGroupFit(group) {
  const node = groupNodes[group.id];
  const { childNodes } = node.content;

  node.tabCount.innerHTML = '';
  node.tabCount.appendChild(document.createTextNode(childNodes.length - 1));

  // fit
  const rect = node.content.getBoundingClientRect();

  const ratio = 0.68;
  let small = false;
  let deck = false;

  let fit = getFit({
    width: rect.width,
    height: rect.height,

    minWidth: 90,
    maxWidth: 250,

    ratio,

    amount: childNodes.length,
  });

  if (fit.pitch === 0) {
    fit = getFit({
      width: rect.width,
      height: rect.height,

      minWidth: 35,
      maxWidth: 89,

      ratio: 1,

      amount: childNodes.length,
    });
  }

  // this is for the card deck view
  if (fit.pitch === 0) {
    deck = true;
    fit = getFit({
      width: rect.width,
      height: rect.height,

      minWidth: 45,
      maxWidth: 250,

      ratio,

      amount: 1,
    });
  }

  let index = 0;

  const w = fit.width;
  const h = w * fit.ratio;

  if (w < 55) {
    small = true;
  }

  if (!deck) {
    node.newtab.style.display = 'block';
  } else {
    node.newtab.style.display = 'none';
  }

  for (let i = 0; i < childNodes.length; i += 1) {
    if (small) {
      childNodes[i].classList.add('small');
    } else {
      childNodes[i].classList.remove('small');
    }

    childNodes[i].style.width = `${w}px`;
    childNodes[i].style.height = `${h}px`;
    childNodes[i].style.left = `${w * (index % Math.floor(fit.pitch))}px`;
    childNodes[i].style.top = `${h * Math.floor(index / Math.floor(fit.pitch))}px`;

    if (deck) {
      childNodes[i].style.left = `${0}px`;
      childNodes[i].style.top = `${0}px`;
    }

    childNodes[i].style.zIndex = index;

    index += 1;
  }
}

export function resizeGroups(groupId, groupRect) {
  const rect = {};

  groups.forEach((group) => {
    const node = groupNodes[group.id].group;
    const groupsRect = node.parentNode.getBoundingClientRect();

    const minw = 150 / groupsRect.width;
    const minh = 150 / groupsRect.height;

    if (groupId !== undefined && groupId === group.id) {
      rect.x = groupRect.x;
      rect.y = groupRect.y;
      rect.w = groupRect.w;
      rect.h = groupRect.h;
    } else {
      rect.x = group.rect.x;
      rect.y = group.rect.y;
      rect.w = group.rect.w;
      rect.h = group.rect.h;
    }

    // do magic

    rect.w = Math.max(rect.w, minw);
    rect.h = Math.max(rect.h, minh);

    // automatic move out of the way stuff

    // ----

    node.style.top = `${rect.y * groupsRect.height}px`;
    node.style.right = `${groupsRect.width - ((rect.x + rect.w) * groupsRect.width)}px`;
    node.style.bottom = `${groupsRect.height - ((rect.y + rect.h) * groupsRect.height)}px`;
    node.style.left = `${rect.x * groupsRect.width}px`;

    let zIndex = group.id;
    if (group.lastMoved) {
      zIndex = group.lastMoved.toString().substr(-9);
    }
    node.style.zIndex = zIndex;

    updateGroupFit(group);
  });
}

export function activateTiling() {
  const numGroups = groups.getLength();
  // nothing to lay out; the grid maths below divides by zero
  if (numGroups === 0) return;

  // get number of groups per row
  const maxGroups = Math.ceil(Math.sqrt(numGroups));
  const quotient = Math.floor(numGroups / maxGroups);
  const remainder = numGroups % maxGroups;

  const gridLayout = Array(quotient).fill(maxGroups);
  if (remainder !== 0) {
    gridLayout.push(remainder);
  }

  const groupIds = groups.getIds();
  let currentIndex = 0;
  // gridLayout[i] = number of cells per row
  for (let i = 0; i < gridLayout.length; i += 1) {
    // j = specific cell in each row
    for (let j = 0; j < gridLayout[i]; j += 1) {
      const rect = {};
      rect.x = j / gridLayout[i];
      rect.y = i / gridLayout.length;
      rect.w = 1.0 / gridLayout[i];
      rect.h = 1.0 / gridLayout.length;
      rect.i = rect.x + rect.w;
      rect.j = rect.y + rect.h;
      groups.get(groupIds[currentIndex]).rect = rect;
      currentIndex += 1;
    }
  }
  // one save and one layout pass for the whole grid, not one per group
  groups.save();
  resizeGroups();
}

// lay groups out for the current mode; call after adding or removing a group
export function relayout() {
  if (document.body.classList.contains('tiling')) {
    activateTiling();
  } else {
    resizeGroups();
  }
}

function removeGroupNode(groupId) {
  groupNodes[groupId].group.parentNode.removeChild(groupNodes[groupId].group);
  delete groupNodes[groupId];
}

async function removeGroup(group) {
  await groups.remove(group.id);
  removeGroupNode(group.id);
  relayout();
  // new tabs join the active group; don't leave it pointing at a deleted one
  const [first] = groups.getIds();
  if (first === undefined) {
    // last group closed: background picks or creates one when the next tab opens
    await groups.clearActive();
  } else if (await groups.getActive() === group.id) {
    await groups.setActive(first);
  }
}

export async function closeGroup(content, group) {
  const { childNodes } = content;
  const tabCount = childNodes.length - 1;

  if (tabCount > 0) {
    const confirmationText = getPluralForm(tabCount, browser.i18n.getMessage('closeGroupWarning', [tabCount]));
    if (window.confirm(confirmationText)) {
      await removeGroup(group);

      forEachTab(async (tab) => {
        // pinned tabs belong to no group, but keep the id from before pinning
        if (tab.pinned) return;
        const groupId = await getGroupId(tab.id);
        if (groupId === group.id) {
          browser.tabs.remove(tab.id);
        }
      });
    }
  } else {
    await removeGroup(group);
  }
}

// Tiling: dragging a group moves it within the tiling order; the others reflow live.
// Hit-test on stored rects (the cells' target positions), not the animating DOM.
// Stable: cell k's position depends only on k, so after a move the cursor
// is over the dragged group.
function tilingReorder(group, node) {
  // a copy of the group follows the cursor. Start the drag on the first move:
  // .dragging hides the group's contents, which on mousedown would swallow
  // clicks (close button) and double-clicks (rename)
  let ghost;
  let dx;
  let dy;
  let r; // #groups doesn't move or resize mid-drag; read it once

  const onmousemove = (event) => {
    event.preventDefault();
    if (!ghost) {
      const g = node.getBoundingClientRect();
      dx = event.clientX - g.left;
      dy = event.clientY - g.top;
      ghost = node.cloneNode(true);
      ghost.className = 'group ghost';
      ghost.style.cssText = `width: ${g.width}px; height: ${g.height}px;`;
      document.body.appendChild(ghost);
      document.body.classList.add('reordering');
      node.classList.add('dragging');
      r = node.parentNode.getBoundingClientRect();
    }
    ghost.style.left = `${event.clientX - dx}px`;
    ghost.style.top = `${event.clientY - dy}px`;

    const x = (event.clientX - r.left) / r.width;
    const y = (event.clientY - r.top) / r.height;

    const ids = groups.getIds();
    const to = ids.findIndex((id) => {
      const { rect } = groups.get(id);
      return x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h;
    });

    if (to !== -1 && ids[to] !== group.id) {
      groups.move(group.id, to);
      activateTiling(); // saves the new order
    }
  };

  document.addEventListener('mousemove', onmousemove, false);
  document.addEventListener('mouseup', () => {
    document.removeEventListener('mousemove', onmousemove);
    ghost?.remove();
    document.body.classList.remove('reordering');
    node.classList.remove('dragging');
  }, { once: true });
}

function groupTransform(group, node, top, right, bottom, left, elem) {
  // don't allow resizing if in tiling mode. Read the class, not the stored
  // layoutMode: that is unset until a mode is first chosen, and awaiting it
  // let a quick mouseup slip past before the listeners below were attached
  if (document.body.classList.contains('tiling')) {
    return;
  }

  document.getElementsByTagName('body')[0].setAttribute('style', `cursor: ${window.getComputedStyle(elem).cursor}`);

  const groupsRect = node.parentNode.getBoundingClientRect();

  const minw = 150 / groupsRect.width;
  const minh = 150 / groupsRect.height;

  const snapDstx = 5 / groupsRect.width;
  const snapDsty = 5 / groupsRect.height;

  const clamp = function clmp(num, min, max) {
    if (num <= min) {
      return min;
    }
    if (num >= max) {
      return max;
    }
    return num;
  };

  let first = true;
  let x; let y; let lx; let
    ly;

  const rect = {};

  const onmousemove = function f(event) {
    event.preventDefault();
    x = event.pageX / groupsRect.width;
    y = event.pageY / groupsRect.height;

    if (first) {
      lx = x;
      ly = y;
      first = false;

      groups.transform(group.id, group.rect);
    }

    rect.x = group.rect.x;
    rect.y = group.rect.y;
    rect.w = Math.max(group.rect.w, minw);
    rect.h = Math.max(group.rect.h, minh);
    rect.i = rect.x + rect.w;
    rect.j = rect.y + rect.h;

    if (top) { rect.y += (y - ly); }
    if (right) { rect.i += (x - lx); }
    if (bottom) { rect.j += (y - ly); }
    if (left) { rect.x += (x - lx); }

    // snap (seems a bit over complicated, but it works for now)
    groups.forEach((_group) => {
      if (_group.id !== group.id) {
        if (top && bottom) {
          rect.y = snapValue(rect.y, _group.rect.y, snapDsty);
          rect.y = snapValue(rect.y, _group.rect.y + _group.rect.h, snapDsty);

          rect.y = snapValue(rect.y + rect.h, _group.rect.y, snapDsty) - rect.h;
          rect.y = snapValue(rect.y + rect.h, _group.rect.y + _group.rect.h, snapDsty) - rect.h;
        } else if (top) {
          rect.y = snapValue(rect.y, _group.rect.y, snapDsty);
          rect.y = snapValue(rect.y, _group.rect.y + _group.rect.h, snapDsty);
        } else if (bottom) {
          rect.j = snapValue(rect.j, _group.rect.y, snapDsty);
          rect.j = snapValue(rect.j, _group.rect.y + _group.rect.h, snapDsty);
        }

        if (left && right) {
          rect.x = snapValue(rect.x, _group.rect.x, snapDstx);
          rect.x = snapValue(rect.x, _group.rect.x + _group.rect.w, snapDstx);

          rect.x = snapValue(rect.x + rect.w, _group.rect.x, snapDstx) - rect.w;
          rect.x = snapValue(rect.x + rect.w, _group.rect.x + _group.rect.w, snapDstx) - rect.w;
        } else if (left) {
          rect.x = snapValue(rect.x, _group.rect.x, snapDstx);
          rect.x = snapValue(rect.x, _group.rect.x + _group.rect.w, snapDstx);
        } else if (right) {
          rect.i = snapValue(rect.i, _group.rect.x, snapDstx);
          rect.i = snapValue(rect.i, _group.rect.x + _group.rect.w, snapDstx);
        }
      }
    });
    // ----

    if (top && right && bottom && left) {
      if (rect.x < 0) {
        rect.x = 0;
        rect.i = rect.x + rect.w;
      }
      // TODO: add option to enable-disable scrolling
      if (rect.i > 1) {
        // rect.i = 1;
        // rect.x = rect.i - rect.w;
      }

      if (rect.y < 0) {
        rect.y = 0;
        rect.j = rect.y + rect.h;
      }
      // TODO: add option to enable-disable scrolling
      if (rect.j > 1) {
        // rect.j = 1;
        // rect.y = rect.j - rect.h;
      }
    } else {
      if (left) { rect.x = clamp(rect.x, 0, rect.i - minw); }
      if (right) { rect.i = clamp(rect.i, rect.x + minw, 1); }

      if (top) { rect.y = clamp(rect.y, 0, rect.j - minh); }
      if (bottom) { rect.j = clamp(rect.j, rect.y + minh, 1); }

      rect.w = Math.max(rect.i - rect.x, minw);
      rect.h = Math.max(rect.j - rect.y, minh);
    }

    resizeGroups(group.id, rect);
  };

  document.addEventListener('mousemove', onmousemove, false);
  document.addEventListener('mouseup', () => {
    if (rect.x !== undefined) {
      groups.transform(group.id, rect);
    }
    document.getElementsByTagName('body')[0].removeAttribute('style');

    document.removeEventListener('mousemove', onmousemove);
  }, { once: true }); // left attached, every later mouseup re-saved this drag's rect
}

export function makeGroupNode(group) {
  // edges
  const top = newElement('div', { class: 'top' });
  const right = newElement('div', { class: 'right' });
  const bottom = newElement('div', { class: 'bottom' });
  const left = newElement('div', { class: 'left' });

  // corners
  const topRight = newElement('div', { class: 'topRight' });
  const bottomRight = newElement('div', { class: 'bottomRight' });
  const bottomLeft = newElement('div', { class: 'bottomLeft' });
  const topLeft = newElement('div', { class: 'topLeft' });

  // header
  const name = newElement('span', { class: 'name', content: group.name });
  const spacer = newElement('span', { class: 'spacer' });
  const input = newElement('input', { type: 'text', value: group.name });

  const tabCount = newElement('span', { class: 'tab_count' });

  const close = newElement('div', { class: 'close', title: browser.i18n.getMessage('closeGroup') });

  const header = newElement('div', { class: 'header', title: browser.i18n.getMessage('dragGroup') }, [name, input, spacer, tabCount, close]);

  // newtab
  const newtab = newElement('div', { class: 'newtab' }, [newElement('div', { class: 'inner' })]);

  // group
  const content = newElement('div', { class: 'content transition', groupId: group.id }, [newtab]);
  content.addEventListener('dragover', groupDragOver, false);
  content.addEventListener('drop', groupDrop, false);

  const inner = newElement('div', { class: 'inner' }, [top, right, bottom, left, topRight, bottomRight, bottomLeft, topLeft, header, content]);
  const node = newElement('div', { class: 'group' }, [inner]);
  tintGroupNode(node, group.name);

  close.addEventListener('click', (event) => {
    event.stopPropagation();
    closeGroup(content, group);
  }, false);

  newtab.addEventListener('click', async (event) => {
    event.stopPropagation();
    await groups.setActive(group.id);
    await browser.tabs.create({ active: true });
  }, false);

  // move content pane as a whole around
  const moveFunc = function f(event) {
    event.stopPropagation();
    // controls never start a drag; no preventDefault so the input can place its cursor
    if (event.target.closest('.close, input, .newtab')) {
      return;
    }
    event.preventDefault();

    if (document.body.classList.contains('tiling')) {
      // tiling reorders only from the header; the content area stays inert
      if (header.contains(event.target)) {
        tilingReorder(group, node);
      }
      return;
    }
    groupTransform(group, node, 1, 1, 1, 1, header);
  };

  inner.addEventListener('mousedown', moveFunc, false);

  // renaming groups
  let editing = false;

  header.addEventListener('dblclick', () => {
    if (!editing) {
      editing = true;

      header.classList.add('edit');
      input.setSelectionRange(0, input.value.length);
      input.focus();
    }
  }, false);

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      input.blur();
    } else if (event.key === 'Escape') {
      // abort: restore the committed name, blur then saves it unchanged
      input.value = name.textContent;
      input.blur();
    }
  }, false);

  input.addEventListener('blur', () => {
    header.classList.remove('edit');
    input.setSelectionRange(0, 0);

    name.innerHTML = '';
    name.appendChild(document.createTextNode(input.value));
    groups.rename(group.id, input.value);
    tintGroupNode(node, input.value);

    editing = false;
  }, false);
  // ----

  // resize
  top.addEventListener('mousedown', function f(event) {
    event.preventDefault();
    event.stopPropagation();
    groupTransform(group, node, 1, 0, 0, 0, this);
  }, false);

  right.addEventListener('mousedown', function f(event) {
    event.preventDefault();
    event.stopPropagation();
    groupTransform(group, node, 0, 1, 0, 0, this);
  }, false);

  bottom.addEventListener('mousedown', function f(event) {
    event.preventDefault();
    event.stopPropagation();
    groupTransform(group, node, 0, 0, 1, 0, this);
  }, false);

  left.addEventListener('mousedown', function f(event) {
    event.preventDefault();
    event.stopPropagation();
    groupTransform(group, node, 0, 0, 0, 1, this);
  }, false);

  topRight.addEventListener('mousedown', function f(event) {
    event.preventDefault();
    event.stopPropagation();
    groupTransform(group, node, 1, 1, 0, 0, this);
  }, false);

  bottomRight.addEventListener('mousedown', function f(event) {
    event.preventDefault();
    event.stopPropagation();
    groupTransform(group, node, 0, 1, 1, 0, this);
  }, false);

  bottomLeft.addEventListener('mousedown', function f(event) {
    event.preventDefault();
    event.stopPropagation();
    groupTransform(group, node, 0, 0, 1, 1, this);
  }, false);

  topLeft.addEventListener('mousedown', function f(event) {
    event.preventDefault();
    event.stopPropagation();
    groupTransform(group, node, 1, 0, 0, 1, this);
  }, false);

  groupNodes[group.id] = {
    group: node,
    content,
    newtab,
    tabCount,
    name,
    input,
  };
  return node;
}

export async function fillGroupNodes() {
  if (modifyingGroupContent) {
    setTimeout(() => fillGroupNodes(), 100);
    return;
  }
  try {
    modifyingGroupContent = true;

    const fragment = {
      pinned: document.createDocumentFragment(),
    };

    groups.forEach((group) => {
      fragment[group.id] = document.createDocumentFragment();
    });

    const tabs = await getAllTabsInWindow();
    const groupIds = await Promise.all(tabs.map((tab) => getGroupId(tab.id)));
    tabs.forEach((tab, i) => {
      if (tab.pinned) {
        fragment.pinned.appendChild(getTabNode(tab.id));
      } else if (groupIds[i] !== -1 && fragment[groupIds[i]]) {
        fragment[groupIds[i]].appendChild(getTabNode(tab.id));
      }
    });

    groups.forEach((group) => {
      groupNodes[group.id].content.insertBefore(fragment[group.id], groupNodes[group.id].newtab);
      updateGroupFit(group);
    });

    groupNodes.pinned.content.appendChild(fragment.pinned);
  } finally {
    modifyingGroupContent = false;
  }
}

export async function initGroupNodes(groupsNode) {
  groups.forEach((group) => {
    groupsNode.appendChild(makeGroupNode(group));
  });

  groupNodes.pinned = {
    content: document.getElementById('pinnedTabs'),
  };
  fillGroupNodes();
}

// Attempt to insert the tab on a best effort basis,
// but fall back to fillGroupNodes if something goes wrong
export async function insertTab(oldTab) {
  if (modifyingGroupContent) {
    setTimeout(() => insertTab(oldTab), 100);
    return;
  }
  try {
    modifyingGroupContent = true;
    // refresh the tab data
    const tab = await browser.tabs.get(oldTab.id);
    const groupId = await getGroupId(tab.id);

    const tabNode = tabNodes[tab.id];

    if (groupId !== -1) {
      const childNodeTabsByIndex = {};
      const tabIndexes = [];
      // Get tabs all at once to make sure the data doesn't change out from under us
      await forEachTab(async (otherTab) => {
        if (groupId === await getGroupId(otherTab.id)) {
          childNodeTabsByIndex[otherTab.index] = otherTab;
          tabIndexes.push(otherTab.index);
        }
      });

      const higherIndexes = tabIndexes.filter((idx) => idx > tab.index);
      const lowerIndexes = tabIndexes.filter((idx) => idx < tab.index);

      if (higherIndexes.length === 0) {
        groupNodes[groupId].newtab.insertAdjacentElement('beforebegin', tabNode.tab);
      } else {
        const childNodes = Array.from(groupNodes[groupId].content.childNodes);
        const sortedIndexes = higherIndexes.sort((a, b) => a - b);
        sortedIndexes.forEach((idx) => {
          const candidateNodeIdx = childNodes.findIndex((node) => Number(node.getAttribute('tabId')) === childNodeTabsByIndex[idx].id);
          if (candidateNodeIdx !== -1) {
            if (lowerIndexes.length > 0) {
              try {
                const nextLowestIdx = Math.max(...lowerIndexes);
                let precedingNodeID = Number(childNodes[candidateNodeIdx - 1].getAttribute('tabId'));
                if (precedingNodeID === tab.id) {
                  precedingNodeID = Number(childNodes[candidateNodeIdx - 2].getAttribute('tabId'));
                }
                if (precedingNodeID !== childNodeTabsByIndex[nextLowestIdx].id) {
                  // Seems like more than one tab is being moved at once.
                  // Rebuild the full UI to maintain consistency.
                  setTimeout(() => fillGroupNodes(), 100);
                }
              } catch {
                // We probably went past the edge of the array, rebuild everything instead.
                setTimeout(() => fillGroupNodes(), 100);
              }
            }
            childNodes[candidateNodeIdx].insertAdjacentElement('beforebegin', tabNode.tab);
          }
        });
        // Couldn't find any nodes with the next highest index.
        // Rebuilding everything just to be safe
        setTimeout(() => fillGroupNodes(), 100);
      }
      // size the inserted tab now; an unsized tab collapses into the top-left corner
      updateGroupFit(groups.get(groupId));
    }
  } finally {
    modifyingGroupContent = false;
  }
}

export function raiseGroup(groupId) {
  const lastMoved = (new Date()).getTime();
  groups.get(groupId).lastMoved = lastMoved;
  groupNodes[groupId].group.style.zIndex = lastMoved.toString().substr(-9);
}
