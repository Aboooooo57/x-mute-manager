# X Mute Words Manager

Edit the muted words of your X (Twitter) account as a simple list, instead of adding them one at a time in Settings.

It's a single userscript that adds a **Muted words** panel to X. You can:

- load the words your account mutes now
- paste words, or open a `.txt` file
- choose who to mute (anyone, or only people you don't follow) and for how long
- see exactly what will change before anything is saved
- save your list as a `.txt` file to back it up or share it

It works slowly on purpose, so it doesn't flood X with requests. See [Limits](#limits).

## Before you use it

This is an unofficial tool and isn't connected to X. It works by clicking through X's own settings pages in your browser. X's automation rules don't allow scripting the website and say it can lead to account suspension, so use it at your own risk.

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/). In Chrome, open the extension's details and turn on **Allow user scripts**.
2. Open the **[install link](https://raw.githubusercontent.com/Aboooooo57/x-mute-manager/main/x-mute-manager.user.js)** and click **Install** when Tampermonkey asks.
3. Reload X and open **Settings**. The blue **Muted words** button is at the bottom right.

If the link only shows code, choose **Create a new script** in Tampermonkey, replace everything in the editor with that code, and save.

### Android

Chrome on Android can't run userscripts and the X app can't be changed, so use Firefox. X keeps muted words on your account, so what you save in Firefox also applies in the X app.

1. Install [Firefox for Android](https://play.google.com/store/apps/details?id=org.mozilla.firefox).
2. In Firefox, open the [Tampermonkey add-on page](https://addons.mozilla.org/android/addon/tampermonkey/) and add it.
3. In Firefox, open the **[install link](https://raw.githubusercontent.com/Aboooooo57/x-mute-manager/main/x-mute-manager.user.js)** and tap **Install**.
4. In Firefox, type `x.com/settings/muted_keywords` in the address bar and sign in. The blue **Muted words** button is at the bottom left.

If the X app opens instead, turn off opening links in apps in Firefox's settings.

Keep Firefox open and on screen while it saves. If your phone closes the page, open it again and tap **Check changes**: it picks up only what's left.

### Use it once, without installing

1. Open [x.com](https://x.com) and sign in.
2. Open the browser console: `Cmd+Option+J` on Mac, `Ctrl+Shift+J` on Windows and Linux.
3. Paste the contents of `x-mute-manager.user.js` and press Enter. Chrome may ask you to type `allow pasting` first.

Only paste code you have read or trust. Anything you run in the console can act on your account.

## Use

1. Click **Load from X** to start from your current words, or **Open .txt** to start from a file.
2. Add or delete lines.
3. Choose who to mute and for how long. This applies to the words being added, not to words already on X.
4. Click **Check changes** and read the summary.
5. Click the **Add** button to save, and keep the tab open until it finishes.

### Removing words

Deleting a line doesn't unmute the word by default. To unmute words that aren't in your list, tick **Also remove words that aren't in this list**, then click **Check changes**. The summary names every word it will remove.

Click **Load from X**, then **Save .txt** first, so you have a backup.

## Limits

The script stays well under the pace X allows. These limits are built in and count both added and removed words:

- at least 5 seconds between changes
- at most 15 changes every 15 minutes
- at most 100 changes in 24 hours
- if X asks it to slow down, it waits as long as X says; the second time in one run, it stops
- after 3 failures in a row, it stops

The count is kept in your browser, so reloading the page doesn't reset it. Please don't raise the limits: they protect your account and X.

These limits don't make the script allowed under X's rules. They only keep it gentle.

## Word lists

One word or phrase per line. Hashtags work, and lines starting with `//` are ignored.

```text
// Spoilers
season finale
#spoilers
```

X matches whole words, not parts of words, so add each form you want to hide. In Persian, add both spellings of words that can use a half-space, such as `می‌خواهم` and `می خواهم`.

Ready-made lists you can load with **Open .txt**:

- [`examples/spoilers.txt`](examples/spoilers.txt): a small sample.
- [`examples/persian-upsetting-words.txt`](examples/persian-upsetting-words.txt): 87 words and phrases about breakups, loneliness, grief, suicide and sexual violence. Mostly Persian, some English.

## Privacy

The script has no server and sends your words only to X. It doesn't read your password. Your unsaved list and the times of recent changes are kept in your browser's local storage for x.com.

## Known limits

- **Speed:** 50 words take about 50 minutes because of the limits above. In our use, X itself accepted about 29 new words every 15 minutes.
- **Expired mutes:** X keeps them in the list. The script points them out when X is set to English, but you have to renew them on X.
- **Testing:** loading words and filling in the form were checked on x.com in December 2026. Removing words, the limits and the phone layout were checked only on a mock copy of the page, and not yet on an Android phone, so start with one or two words.
- **Page changes:** the script depends on how X's settings pages are built and may stop working if X changes them.
