const API = 'https://fgomaujsdblpzxhnnqrg.supabase.co/functions/v1/aubreemenu-api';
const $ = id => document.getElementById(id);
const menuTitle = $('menu-title');
const homeTitle = menuTitle.textContent;
const adminSessionKey = 'aubreemenu-admin-session';
let menus = [], adminUnlocked = false, editing = null, deleting = null;
let sessionToken = '';
try { sessionToken = localStorage.getItem(adminSessionKey) || ''; } catch {}
let savingOrder = false;

async function api(action, data = {}) {
  const token = action === 'listMenuTree' || action === 'login' ? '' : sessionToken;
  const payload = token ? {action, ...data, sessionToken: token} : {action, ...data};
  const response = await fetch(API, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000)
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && token && token === sessionToken) {
      try {
        if (localStorage.getItem(adminSessionKey) === token) localStorage.removeItem(adminSessionKey);
      } catch {}
      sessionToken = '';
      adminUnlocked = false;
      render();
    }
    throw Object.assign(new Error(result.error || 'Unable to complete this request. Please try again.'),
      {status: response.status});
  }
  return result;
}

function button(label, entry, onClick) {
  const control = document.createElement('button');
  control.type = 'button';
  control.textContent = label;
  control.setAttribute('aria-label', `${label} ${entry.name}`);
  control.onclick = onClick;
  return control;
}

function menuRow(entry, menu, entries) {
  const isMenu = !entry.url;
  const row = document.createElement('li');
  const link = document.createElement('a');
  link.textContent = entry.name;
  link.href = isMenu ? '#' + entry.id : entry.url;
  row.append(link);
  if (adminUnlocked) {
    const actions = document.createElement('div');
    actions.className = 'row-actions';
    const edit = () => editEntry(menu, entry, isMenu);
    if (entries.length > 1) actions.append(reorderHandle(row, entry, menu, entries));
    actions.append(button(isMenu ? 'Rename' : 'Edit', entry, edit),
      button('Delete', entry, () => confirmDelete(entry, isMenu)));
    row.append(actions);
  }
  return row;
}

function reorderHandle(row, entry, menu, entries) {
  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'reorder-handle';
  handle.textContent = '⠿';
  handle.setAttribute('aria-label', `Reorder ${entry.name}`);
  handle.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown');
  handle.title = 'Drag to reorder or use the Up and Down arrow keys';
  handle.disabled = savingOrder;

  let drag = null;
  function clearDropTarget() {
    drag?.target?.classList.remove('drop-before', 'drop-after');
  }

  handle.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0 || savingOrder) return;
    handle.focus({preventScroll: true});
    handle.setPointerCapture(event.pointerId);
    drag = {pointerId: event.pointerId, startY: event.clientY, target: null, after: false};
  };
  handle.onpointermove = event => {
    if (drag?.pointerId !== event.pointerId || Math.abs(event.clientY - drag.startY) < 4 && !drag.target) return;
    clearDropTarget();
    const list = row.parentElement;
    const pointedRow = document.elementFromPoint(event.clientX, event.clientY)?.closest('li');
    drag.target = pointedRow?.parentElement === list && pointedRow !== row ? pointedRow : null;
    if (!drag.target) return;
    const bounds = drag.target.getBoundingClientRect();
    drag.after = event.clientY >= bounds.top + bounds.height / 2;
    drag.target.classList.add(drag.after ? 'drop-after' : 'drop-before');
  };
  handle.onpointerup = event => {
    if (drag?.pointerId !== event.pointerId) return;
    const {target, after} = drag;
    clearDropTarget();
    drag = null;
    if (!target) return;
    const rows = [...row.parentElement.children];
    const from = rows.indexOf(row);
    const boundary = rows.indexOf(target) + Number(after);
    saveOrder(entries, menu, from, boundary - Number(from < boundary));
  };
  handle.onlostpointercapture = () => {
    clearDropTarget();
    drag = null;
  };
  handle.onkeydown = event => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const from = entries.indexOf(entry);
    saveOrder(entries, menu, from, from + (event.key === 'ArrowUp' ? -1 : 1));
  };
  return handle;
}

async function saveOrder(entries, menu, from, to) {
  if (savingOrder || !adminUnlocked || to < 0 || to >= entries.length || from === to) return;
  const reordered = [...entries];
  const [moved] = reordered.splice(from, 1);
  reordered.splice(to, 0, moved);
  const page = location.hash;
  savingOrder = true;
  $('menus').setAttribute('aria-busy', 'true');
  $('status').textContent = 'Saving order…';
  let focusIndex = from;
  try {
    await api('reorder', {menuId: menu?.id ?? null, ids: reordered.map(entry => entry.id)});
    reordered.forEach((entry, index) => { entry.sortOrder = index + 1; });
    focusIndex = to;
    $('status').textContent = `${moved.name} moved to position ${to + 1} of ${entries.length}.`;
  } catch (error) {
    $('status').textContent = `Could not save order. ${error.message}`;
  } finally {
    savingOrder = false;
    $('menus').removeAttribute('aria-busy');
    render();
    if (location.hash === page) {
      $('menus').children[focusIndex]?.querySelector('.reorder-handle')?.focus({preventScroll: true});
    }
  }
}

function render() {
  const menu = menus.find(entry => '#' + entry.id === location.hash);
  const children = menus.filter(entry => (entry.parentId ?? null) === (menu?.id ?? null));
  const entries = [...children, ...(menu?.items ?? [])].sort(
    (a, b) => (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER)
  );
  menuTitle.textContent = menu?.name || homeTitle;
  $('menus').classList.toggle('subject-links', Boolean(menu));
  $('menus').replaceChildren(...entries.map(entry => menuRow(entry, menu, entries)));
  $('empty').hidden = entries.length > 0 || !loaded;
  $('empty').textContent = menu ? 'This menu is empty.' : 'No menus yet.';
  $('add-actions').hidden = !adminUnlocked || !loaded;
  $('add-menu').onclick = () => editEntry(menu, null, true);
  $('add-item').hidden = !menu;
  $('add-item').onclick = () => editEntry(menu, null, false);
}

let loaded = false;
async function refresh() {
  try {
    menus = await api('listMenuTree');
    loaded = true;
    $('status').textContent = '';
    render();
  } catch (error) {
    $('status').textContent = `Could not load menus. ${error.message} Reload the page to try again.`;
  }
}

function editEntry(menu, entry, isMenu) {
  editing = {id: entry?.id, menuId: menu?.id, isMenu};
  $('editor-title').textContent = isMenu
    ? (entry ? 'Rename menu' : 'Add menu')
    : `${entry ? 'Edit' : 'Add'} item · ${menu.name}`;
  $('name-label').textContent = isMenu ? 'Menu name' : 'Item name';
  $('item-name').value = entry?.name || '';
  $('item-url').value = entry?.url || '';
  $('url-field').hidden = isMenu;
  $('item-url').disabled = isMenu;
  $('save-entry').textContent = isMenu ? 'Save menu' : 'Save item';
  $('edit-error').textContent = '';
  $('editor').showModal();
  $('item-name').focus();
}

function confirmDelete(entry, isMenu) {
  deleting = {id: entry.id, isMenu};
  $('delete-title').textContent = isMenu ? 'Delete menu?' : 'Delete item?';
  $('delete-description').textContent = isMenu
    ? `Delete “${entry.name}” and all submenus and links inside it?`
    : `Delete “${entry.name}”?`;
  $('delete-confirm').textContent = isMenu ? 'Delete menu' : 'Delete item';
  $('delete-error').textContent = '';
  $('delete-dialog').showModal();
}

window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
  menuTitle.focus({preventScroll: true});
});
$('back').onclick = () => {
  if (history.length > 1) {
    history.back();
  } else if (location.hash) {
    const menu = menus.find(entry => '#' + entry.id === location.hash);
    location.replace('#' + (menu?.parentId ?? ''));
  }
};
$('skip-menu').onclick = event => {
  event.preventDefault();
  $('menu-title').focus();
};
function promptForPasscode() {
  $('passcode').value = '';
  $('login-error').textContent = '';
  $('login').showModal();
  $('passcode').focus();
}
function unlockAdmin() {
  adminUnlocked = true;
  render();
  $('status').textContent = '';
}
$('admin').onclick = async () => {
  if (adminUnlocked) {
    $('admin-options').showModal();
    return;
  }
  if (!sessionToken) {
    promptForPasscode();
    return;
  }
  $('admin').disabled = true;
  try {
    await api('resume');
    unlockAdmin();
  } catch (error) {
    if (error.status === 401) promptForPasscode();
    else $('status').textContent = `Could not unlock Admin. ${error.message}`;
  } finally {
    $('admin').disabled = false;
  }
};
$('lock-admin').onclick = () => {
  adminUnlocked = false;
  $('admin-options').close();
  render();
  $('status').textContent = '';
};
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());
async function submit(event,errorId,work){event.preventDefault();const b=event.submitter;b.disabled=true;$(errorId).textContent='';try{await work()}catch(e){$(errorId).textContent=e.message}finally{b.disabled=false}}
$('login-form').onsubmit = event => submit(event, 'login-error', async () => {
  const passcode = $('passcode').value;
  $('passcode').value = '';
  const result = await api('login', {passcode});
  if (!result.sessionToken) throw Error('Could not start an admin session. Please try again.');
  sessionToken = result.sessionToken;
  try { localStorage.setItem(adminSessionKey, sessionToken); } catch {}
  $('login').close();
  unlockAdmin();
});
$('change-passcode').onclick=()=>{
  $('admin-options').close();
  $('change-passcode-error').textContent='';
  $('passcode-dialog').showModal();
};
$('passcode-dialog').onclose=()=>$('change-passcode-form').reset();
$('passcode-dialog').oncancel=e=>{
  if($('cancel-passcode-change').disabled)e.preventDefault();
};
$('change-passcode-form').onsubmit=e=>submit(e,'change-passcode-error',async()=>{
  const newPasscode=$('new-passcode').value;
  if(newPasscode!==$('confirm-passcode').value)throw Error('The new passcodes do not match.');
  const cancel=$('cancel-passcode-change');
  cancel.disabled=true;
  try{
    await api('changePasscode',{newPasscode});
    $('passcode-dialog').close();
    $('status').textContent='Admin passcode changed.';
  }finally{
    cancel.disabled=false;
  }
});
$('item-form').onsubmit = event => submit(event, 'edit-error', async () => {
  const {id, isMenu, menuId} = editing;
  const name = $('item-name').value.trim();
  if (!name) throw Error(isMenu ? 'Enter a menu name.' : 'Enter an item name.');
  if (isMenu) {
    await api(id ? 'renameMenu' : 'addMenu', {id, name, parentId: menuId ?? null});
  } else {
    const url = $('item-url').value.trim();
    let protocol;
    try { protocol = new URL(url).protocol; } catch {}
    if (!['http:', 'https:'].includes(protocol)) throw Error('Use an http:// or https:// URL.');
    await api(id ? 'update' : 'add', {id, menuId, name, url});
  }
  $('editor').close();
  await refresh();
  $('menu-title').focus();
});
$('delete-form').onsubmit = event => submit(event, 'delete-error', async () => {
  await api(deleting.isMenu ? 'deleteMenu' : 'delete', {id: deleting.id});
  $('delete-dialog').close();
  await refresh();
  $('menu-title').focus();
});
try {
  const size = localStorage.getItem('aubreemenu-text-size');
  if (['28', '34', '42'].includes(size)) document.documentElement.style.fontSize = `${size}px`;
} catch {}
refresh();
