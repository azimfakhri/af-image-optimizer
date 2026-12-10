/** How to install the app when the browser has no prompt we can trigger. Plain words, for people who've never done this. */
export interface InstallHelp {
  /** Steps in order. Empty when the browser can't install apps. */
  steps: string[];
  note?: string;
}

export function installHelp(userAgent: string, maxTouchPoints = 0): InstallHelp {
  // iPads report a Mac user agent, so touch support tells them apart.
  const ios = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
  if (ios) {
    return {
      steps: ['Tap the Share button (the square with an arrow pointing up).', 'Scroll down and tap "Add to Home Screen".', 'Tap "Add". The app appears on your Home Screen.'],
      note: 'On older iPhones and iPads, this only works in Safari.',
    };
  }
  const android = /Android/.test(userAgent);
  if (/Firefox\//.test(userAgent)) {
    return android
      ? { steps: ['Tap the menu button (three dots).', 'Tap "Install" or "Add to Home screen".'] }
      : { steps: [], note: 'Firefox on computers can\'t install apps, but this page still works offline. Bookmark it to find it again.' };
  }
  if (/Chrome\/|Chromium\/|Edg\//.test(userAgent)) {
    return android
      ? { steps: ['Tap the menu button (three dots).', 'Tap "Install app" or "Add to Home screen".'] }
      : { steps: ['Open the browser menu (three dots, top right).', 'Choose "Install Image Optimizer". It may be under "Save and share" or "Apps".'] };
  }
  if (/Safari\//.test(userAgent) && /Macintosh/.test(userAgent)) {
    return { steps: ['Open the File menu at the top of the screen.', 'Choose "Add to Dock".'] };
  }
  return { steps: [], note: 'Look for "Install" or "Add to Home Screen" in your browser\'s menu. If it isn\'t there, this page still works offline.' };
}
