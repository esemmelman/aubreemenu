import {test, expect} from '@playwright/test';

test.use({hasTouch: true});

async function mockMenus(page) {
  let menus = [
    {id: 'spanish', name: 'Spanish', items: [{id: 'practice', name: 'Practice', url: 'https://example.com/'}]},
    {id: 'english', name: 'English', items: []}
  ];
  let passcode = 'test-only';
  let activeToken = '';
  let nextMenuId = 1;
  await page.route('**/functions/v1/aubreemenu-api', async route => {
    const body = route.request().postDataJSON();
    if (body.action === 'listMenuTree') return route.fulfill({json: menus});
    if (body.action === 'login') {
      if (body.passcode !== passcode) {
        return route.fulfill({status: 401, json: {error: 'Incorrect passcode.'}});
      }
      activeToken = 'mock-admin-session';
      return route.fulfill({json: {ok: true, sessionToken: activeToken}});
    }
    if (!activeToken || body.sessionToken !== activeToken) {
      return route.fulfill({status: 401, json: {error: 'Admin session expired.'}});
    }
    if (body.action === 'changePasscode') passcode = body.newPasscode;
    if (body.action === 'reorder') {
      const menu = menus.find(entry => entry.id === body.menuId);
      const entries = [...menus, ...(menu?.items ?? [])];
      body.ids.forEach((id, index) => { entries.find(entry => entry.id === id).sortOrder = index + 1; });
    }
    if (body.action === 'addMenu') {
      menus.push({id: `new-menu-${nextMenuId++}`, parentId: body.parentId, name: body.name, items: []});
    }
    if (body.action === 'renameMenu') menus.find(menu => menu.id === body.id).name = body.name;
    if (body.action === 'deleteMenu') menus = menus.filter(menu => menu.id !== body.id);
    if (body.action === 'add') {
      const menu = menus.find(entry => entry.id === body.menuId);
      menu.items.push({id: 'new-item', name: body.name, url: body.url});
    }
    if (body.action === 'update') {
      const menu = menus.find(entry => entry.id === body.menuId);
      Object.assign(menu.items.find(item => item.id === body.id), {name: body.name, url: body.url});
    }
    if (body.action === 'delete') {
      for (const menu of menus) menu.items = menu.items.filter(item => item.id !== body.id);
    }
    await route.fulfill({json: {ok: true}});
  });
  return () => { activeToken = ''; };
}

async function unlock(page, passcode) {
  await page.getByRole('button', {name: 'Admin', exact: true}).click();
  await page.getByLabel('Passcode', {exact: true}).fill(passcode);
  await page.getByRole('button', {name: 'Unlock editing'}).click();
}

test('admin can create, rename and delete menus and their links', async ({page}) => {
  await mockMenus(page);
  await page.goto('/');
  await expect(page.getByRole('button', {name: 'Add menu'})).toBeHidden();
  await unlock(page, 'wrong');
  await expect(page.getByRole('alert').filter({hasText: 'Incorrect passcode.'})).toBeVisible();
  await page.getByLabel('Passcode', {exact: true}).fill('test-only');
  await page.getByRole('button', {name: 'Unlock editing'}).click();

  await page.getByRole('button', {name: 'Add menu'}).click();
  await page.getByLabel('Menu name').fill('Art');
  await page.getByRole('button', {name: 'Save menu'}).click();
  await page.getByRole('link', {name: 'Art'}).click();
  await expect(page.getByText('This menu is empty.')).toBeVisible();

  await page.getByRole('button', {name: 'Add item'}).click();
  await page.getByLabel('Item name').fill('Sketchbook');
  await page.getByLabel('URL').fill('https://example.com/');
  await page.getByRole('button', {name: 'Save item'}).click();

  await page.getByRole('button', {name: 'Back'}).click();
  await page.getByRole('button', {name: 'Rename Art'}).click();
  await page.getByLabel('Menu name').fill('Studio');
  await page.getByRole('button', {name: 'Save menu'}).click();
  await page.getByRole('link', {name: 'Studio'}).click();
  await page.getByRole('button', {name: 'Edit Sketchbook'}).click();
  await page.getByLabel('Item name').fill('Drawing guide');
  await page.getByRole('button', {name: 'Save item'}).click();
  await expect(page.getByRole('link', {name: 'Drawing guide'})).toBeVisible();

  await page.getByRole('button', {name: 'Delete Drawing guide'}).click();
  await page.getByRole('button', {name: 'Delete item', exact: true}).click();
  await expect(page.getByRole('link', {name: 'Drawing guide'})).toBeHidden();
  await page.getByRole('button', {name: 'Back'}).click();
  await page.getByRole('button', {name: 'Delete Studio'}).click();
  await expect(page.getByRole('dialog')).toContainText('and all submenus and links inside it');
  await page.getByRole('button', {name: 'Cancel'}).click();
  await expect(page.getByRole('link', {name: 'Studio'})).toBeVisible();
  await page.getByRole('button', {name: 'Delete Studio'}).click();
  await page.getByRole('button', {name: 'Delete menu', exact: true}).click();
  await expect(page.getByRole('link', {name: 'Studio'})).toBeHidden();
  await expect(page.getByRole('link', {name: 'Spanish'})).toBeVisible();
});

test('Admin remembers this browser until its session expires', async ({page, browser}) => {
  const expireSession = await mockMenus(page);
  await page.addInitScript(() => localStorage.setItem('aubreemenu-text-size', '42'));
  await page.goto('/');
  await unlock(page, 'test-only');
  await page.getByRole('button', {name: 'Admin', exact: true}).click();
  await page.getByRole('button', {name: 'Change passcode'}).click();
  await expect(page.getByLabel('Current passcode', {exact: true})).toHaveCount(0);
  await page.getByLabel('New passcode', {exact: true}).fill('updated-test-only');
  await page.getByLabel('Confirm new passcode', {exact: true}).fill('mismatch');
  await page.getByRole('button', {name: 'Save passcode'}).click();
  await expect(page.getByRole('alert').filter({hasText: 'The new passcodes do not match.'})).toBeVisible();
  await page.getByLabel('Confirm new passcode', {exact: true}).fill('updated-test-only');
  await page.getByRole('button', {name: 'Save passcode'}).click();
  await expect(page.getByRole('status')).toHaveText('Admin passcode changed.');
  await page.getByRole('button', {name: 'Admin', exact: true}).click();
  await page.getByRole('button', {name: 'Lock admin'}).click();
  await expect(page.getByRole('button', {name: 'Add menu'})).toBeHidden();
  await page.getByRole('button', {name: 'Admin', exact: true}).click();
  await expect(page.getByRole('button', {name: 'Add menu'})).toBeVisible();
  await page.setViewportSize({width: 390, height: 844});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.reload();
  await expect(page.locator('html')).toHaveCSS('font-size', '42px');
  await page.getByRole('button', {name: 'Admin', exact: true}).click();
  await expect(page.getByRole('button', {name: 'Add menu'})).toBeVisible();
  await expect(page.getByRole('dialog', {name: 'Admin access'})).toBeHidden();

  const otherBrowser = await browser.newContext();
  try {
    const otherPage = await otherBrowser.newPage();
    await mockMenus(otherPage);
    await otherPage.goto(page.url());
    await otherPage.getByRole('button', {name: 'Admin', exact: true}).click();
    await expect(otherPage.getByRole('dialog', {name: 'Admin access'})).toBeVisible();
  } finally {
    await otherBrowser.close();
  }

  expireSession();
  await page.reload();
  await page.getByRole('button', {name: 'Admin', exact: true}).click();
  await expect(page.getByRole('dialog', {name: 'Admin access'})).toBeVisible();
  await page.getByLabel('Passcode', {exact: true}).fill('test-only');
  await page.getByRole('button', {name: 'Unlock editing'}).click();
  await expect(page.getByRole('alert').filter({hasText: 'Incorrect passcode.'})).toBeVisible();
  await page.getByLabel('Passcode', {exact: true}).fill('updated-test-only');
  await page.getByRole('button', {name: 'Unlock editing'}).click();
  await expect(page.getByRole('button', {name: 'Add menu'})).toBeVisible();
});

test('network errors provide a retry path', async ({page}) => {
  await page.route('**/functions/v1/aubreemenu-api', route => route.abort());
  await page.goto('/');
  await expect(page.getByRole('status')).toContainText('Could not load menus');
  await expect(page.getByRole('status')).toContainText('Reload the page to try again.');
});

test('each menu can contain submenus and links together', async ({page}) => {
  await mockMenus(page);
  await page.goto('/');
  await unlock(page, 'test-only');
  await page.getByRole('link', {name: 'Spanish', exact: true}).click();
  await expect(page.getByRole('button', {name: 'Add item', exact: true})).toBeVisible();

  for (const name of ['Vocabulary', 'Verbs']) {
    await page.getByRole('button', {name: 'Add menu', exact: true}).click();
    await page.getByLabel('Menu name').fill(name);
    await page.getByRole('button', {name: 'Save menu'}).click();
    await page.getByRole('link', {name, exact: true}).click();
    await expect(page.getByRole('heading', {name, exact: true})).toBeVisible();
  }

  await page.getByRole('button', {name: 'Add item', exact: true}).click();
  await page.getByLabel('Item name').fill('Verb practice');
  await page.getByLabel('URL').fill('https://example.com/verbs');
  await page.getByRole('button', {name: 'Save item'}).click();
  await expect(page.getByRole('link', {name: 'Verb practice'})).toHaveAttribute('href', 'https://example.com/verbs');

  const back = page.getByRole('button', {name: 'Back', exact: true});
  await back.click();
  await expect(page.getByRole('heading', {name: 'Vocabulary', exact: true})).toBeVisible();
  await back.click();
  await page.getByRole('button', {name: 'Reorder Practice'}).press('ArrowUp');
  const entries = page.getByRole('navigation').getByRole('link');
  await expect(entries).toHaveText(['Practice', 'Vocabulary']);
  await page.reload();
  await expect(entries).toHaveText(['Practice', 'Vocabulary']);
  await back.click();
  await expect(entries).toHaveText(['Spanish', 'English']);
});

test('admin can reorder menus and links with a mouse, keyboard and touch', async ({page}) => {
  await mockMenus(page);
  await page.goto('/');
  await expect(page.getByRole('button', {name: 'Reorder English'})).toHaveCount(0);
  await unlock(page, 'test-only');
  const grip = page.getByRole('button', {name: 'Reorder English'});
  await grip.scrollIntoViewIfNeeded();
  const from = await grip.boundingBox();
  const target = await page.getByRole('link', {name: 'Spanish', exact: true}).boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + 4, {steps: 10});
  await page.mouse.up();
  const links = page.getByRole('navigation').getByRole('link');
  await expect(links).toHaveText(['English', 'Spanish']);

  await page.getByRole('link', {name: 'Spanish', exact: true}).click();
  await page.getByRole('button', {name: 'Add item'}).click();
  await page.getByLabel('Item name').fill('Vocabulary');
  await page.getByLabel('URL').fill('https://example.com/');
  await page.getByRole('button', {name: 'Save item'}).click();
  const vocabulary = page.getByRole('button', {name: 'Reorder Vocabulary'});
  await vocabulary.press('ArrowUp');
  await expect(links).toHaveText(['Vocabulary', 'Practice']);
  await expect(vocabulary).toBeFocused();

  const practiceGrip = page.getByRole('button', {name: 'Reorder Practice'});
  await practiceGrip.scrollIntoViewIfNeeded();
  const touchFrom = await practiceGrip.boundingBox();
  const touchTo = await page.getByRole('link', {name: 'Vocabulary', exact: true}).boundingBox();
  const touch = await page.context().newCDPSession(page);
  await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [
    {x: touchFrom.x + touchFrom.width / 2, y: touchFrom.y + touchFrom.height / 2}
  ]});
  await touch.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [
    {x: touchTo.x + touchTo.width / 2, y: touchTo.y + 4}
  ]});
  await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await touch.detach();
  await expect(links).toHaveText(['Practice', 'Vocabulary']);

  await page.reload();
  await expect(links).toHaveText(['Practice', 'Vocabulary']);
  await page.getByRole('button', {name: 'Back'}).click();
  await expect(links).toHaveText(['English', 'Spanish']);
});

test('mobile taps open a menu and navigate to a link', async ({page}) => {
  await mockMenus(page);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/');
  await page.getByRole('link', {name: 'Spanish'}).tap();
  await expect(page.getByRole('heading', {name: 'Spanish'})).toBeFocused();
  await page.goBack();
  await expect(page.getByRole('heading', {name: "Aubree's Menu"})).toBeVisible();
  await page.getByRole('link', {name: 'Spanish'}).tap();
  const link = page.getByRole('link', {name: 'Practice'});
  await expect(link).toHaveAttribute('href', 'https://example.com/');
  await page.route('https://example.com/', route => route.fulfill({body: 'Practice link'}));
  await Promise.all([page.waitForURL('https://example.com/'), link.tap()]);
});
