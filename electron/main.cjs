const { app, BrowserWindow, net, protocol, session, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const APP_SCHEME = 'bookpos';
const APP_HOST = 'app';
const DIST_DIR = path.resolve(__dirname, '..', 'dist');

protocol.registerSchemesAsPrivileged([{
  scheme: APP_SCHEME,
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    corsEnabled: true,
    stream: true,
    allowServiceWorkers: true
  }
}]);

function isInsideDist(filePath) {
  const relative = path.relative(DIST_DIR, filePath);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function installAppProtocol() {
  protocol.handle(APP_SCHEME, async request => {
    try {
      const url = new URL(request.url);
      if (url.hostname !== APP_HOST || request.method !== 'GET') {
        return new Response('Not found', { status: 404 });
      }

      let pathname = decodeURIComponent(url.pathname || '/');
      if (pathname === '/' || pathname.endsWith('/')) pathname += 'index.html';

      const filePath = path.resolve(DIST_DIR, `.${pathname}`);
      if (!isInsideDist(filePath)) return new Response('Forbidden', { status: 403 });

      return net.fetch(pathToFileURL(filePath).toString());
    } catch (error) {
      console.error('BookPOS app resource error:', error);
      return new Response('Unable to load this BookPOS resource.', { status: 500 });
    }
  });
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 760,
    minHeight: 620,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#F7F7F2',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  window.once('ready-to-show', () => window.show());
  window.webContents.setWindowOpenHandler(({ url }) => {
    // The receipt workflow opens an about:blank window synchronously from the checkout click.
    if (url === 'about:blank') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            webSecurity: true
          }
        }
      };
    }
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`${APP_SCHEME}://${APP_HOST}/`)) {
      event.preventDefault();
      if (url.startsWith('https://') || url.startsWith('http://')) {
        void shell.openExternal(url);
      }
    }
  });

  void window.loadURL(`${APP_SCHEME}://${APP_HOST}/`);
  return window;
}

app.whenReady().then(() => {
  installAppProtocol();

  const appSession = session.defaultSession;
  appSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    const cameraOnly = permission === 'media' && Array.isArray(details?.mediaTypes)
      && details.mediaTypes.includes('video') && !details.mediaTypes.includes('audio');
    callback(cameraOnly);
  });
  appSession.setPermissionCheckHandler((_webContents, permission, _origin, details) => {
    return permission === 'media' && Array.isArray(details?.mediaTypes)
      && details.mediaTypes.includes('video') && !details.mediaTypes.includes('audio');
  });

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
