import { errorMsg } from '../core/i18n';
import { handle, onAlarm, pauseAfterBrowserRestart, resumeActive } from '../background/orchestrator';
import type { Request } from '../background/messages';

export default defineBackground(() => {
  // Icon click: opens the app in a full tab.
  browser.action.onClicked.addListener(() => {
    void browser.tabs.create({ url: browser.runtime.getURL('/app.html') });
  });

  // Only the extension's own pages can drive the transfer.
  browser.runtime.onMessage.addListener((message: Request, sender) => {
    const fromExtensionPage = sender.id === browser.runtime.id && (!sender.tab || sender.url?.startsWith(browser.runtime.getURL('/')));
    if (!fromExtensionPage) return undefined;
    return handle(message).then(
      (value) => ({ ok: true, value }),
      // The error travels as a translatable message: the UI shows it in its language.
      (e: unknown) => ({ ok: false, error: errorMsg(e) }),
    );
  });

  browser.alarms.onAlarm.addListener((alarm) => onAlarm(alarm.name));

  // storage.session is cleared when the browser closes:
  // - marker present → the service worker just woke up: resume the active job;
  // - marker absent → the browser started: pause, the user will resume.
  void (async () => {
    const { awake } = await browser.storage.session.get('awake');
    if (awake) {
      await resumeActive();
    } else {
      await pauseAfterBrowserRestart();
      await browser.storage.session.set({ awake: true });
    }
  })();
});
