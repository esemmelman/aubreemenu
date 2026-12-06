const API = 'https://fgomaujsdblpzxhnnqrg.supabase.co/functions/v1/aubreemenu-api';
const $ = id => document.getElementById(id);
const menuTitle = $('menu-title');
const homeTitle = [...menuTitle.childNodes];
const homeTitleLabel = menuTitle.getAttribute('aria-label');
let menus = [], passcode = '', editing = null, deleting = null;

async function api(action, data = {}) {
  const payload = action === 'listMenus' ? {action} : {action, ...data, passcode};
  const response = await fetch(API, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Unable to complete this request. Please try again.');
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

function menuRow(entry, menu) {
  const row = document.createElement('li');
  const link = document.createElement('a');
  link.textContent = entry.name;
  link.href = menu ? entry.url : '#' + entry.id;
  row.append(link);
  if (passcode) {
    const actions = document.createElement('div');
    actions.className = 'row-actions';
    const edit = menu ? () => editEntry(menu, entry) : () => editEntry(null, entry);
    actions.append(button(menu ? 'Edit' : 'Rename', entry, edit),
      button('Delete', entry, () => confirmDelete(entry, !menu)));
    row.append(actions);
  }
  return row;
}

function render() {
  const menu = menus.find(entry => '#' + entry.id === location.hash);
  const entries = menu ? menu.items : menus;
  menuTitle.closest('nav').classList.toggle('home-menu', !menu);
  if (menu) {
    menuTitle.textContent = menu.name;
    menuTitle.removeAttribute('aria-label');
  } else {
    menuTitle.replaceChildren(...homeTitle);
    menuTitle.setAttribute('aria-label', homeTitleLabel);
  }
  $('main-menu').hidden = !menu;
  $('menus').replaceChildren(...entries.map(entry => menuRow(entry, menu)));
  $('empty').hidden = entries.length > 0 || !loaded;
  $('empty').textContent = menu ? 'No links in this menu yet.' : 'No menus yet.';
  $('admin').textContent = passcode ? 'Lock admin' : 'Admin';
  $('change-passcode').hidden = !passcode;
  $('add-entry').hidden = !passcode || !loaded;
  $('add-entry').textContent = menu ? 'Add item' : 'Add menu';
  $('add-entry').onclick = () => editEntry(menu);
}

let loaded = false;
async function refresh() {
  $('refresh').disabled = true;
  try {
    menus = await api('listMenus');
    loaded = true;
    $('status').textContent = '';
    render();
  } catch (error) {
    $('status').textContent = `Could not load menus. ${error.message}`;
  } finally {
    $('refresh').disabled = false;
  }
}

function editEntry(menu, entry) {
  const isMenu = !menu;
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
    ? `Delete “${entry.name}” and all links inside it?`
    : `Delete “${entry.name}”?`;
  $('delete-confirm').textContent = isMenu ? 'Delete menu' : 'Delete item';
  $('delete-error').textContent = '';
  $('delete-dialog').showModal();
}

window.addEventListener('hashchange', () => {
  render();
  $('menu-title').focus();
});
$('skip-menu').onclick = event => {
  event.preventDefault();
  $('menu-title').focus();
};
$('admin').onclick=()=>{if(passcode){passcode='';render();$('status').textContent='Admin editing is locked.'}else{$('passcode').value='';$('login-error').textContent='';$('login').showModal();$('passcode').focus()}};
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());
async function submit(event,errorId,work){event.preventDefault();const b=event.submitter;b.disabled=true;$(errorId).textContent='';try{await work()}catch(e){$(errorId).textContent=e.message}finally{b.disabled=false}}
$('login-form').onsubmit=e=>submit(e,'login-error',async()=>{passcode=$('passcode').value;try{await api('login')}catch(err){passcode='';throw err}finally{$('passcode').value=''}$('login').close();render();$('status').textContent='Admin editing is unlocked. Lock admin when finished.'});
$('change-passcode').onclick=()=>{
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
    passcode=newPasscode;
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
    await api(id ? 'renameMenu' : 'addMenu', {id, name});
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
$('refresh').onclick=refresh;
try{const size=localStorage.getItem('aubreemenu-text-size');if(['28','34','42'].includes(size)){$('text-size').value=size;document.documentElement.style.fontSize=`${size}px`}}catch{}
$('text-size').onchange=e=>{document.documentElement.style.fontSize=`${e.target.value}px`;try{localStorage.setItem('aubreemenu-text-size',e.target.value)}catch{}};
refresh();
