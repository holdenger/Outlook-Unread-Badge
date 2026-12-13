import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../settings-store.js", import.meta.url), "utf8");

function windowsSettings(initial = {}) {
  function area(data) {
    return {
      async get(keys) {
        return Object.fromEntries([].concat(keys).filter(k => k in data).map(k => [k, data[k]]));
      },
      async set(values) { Object.assign(data, values); },
      async remove(keys) { keys.forEach(key => delete data[key]); }
    };
  }
  const context = {
    navigator: { platform: "Win32" },
    chrome: { storage: { sync: area(initial), local: area({}) } },
    setTimeout, clearTimeout
  };
  runInNewContext(script, context);
  return context.OutlookUnreadBadgeSettings;
}

test("Windows enables the badge by default and on reset", async () => {
  const clean = windowsSettings();
  assert.equal((await clean.loadSettings()).display.showUnreadOnAppIcon, true);
  const old = windowsSettings({ showUnreadOnAppIcon: false });
  assert.equal((await old.loadSettings()).display.showUnreadOnAppIcon, false);
  assert.equal((await old.resetSettings()).display.showUnreadOnAppIcon, true);
});

test("Windows upgrades preserve saved choices and default only missing badge settings", async () => {
  for (const value of [false, true, undefined]) {
    const store = windowsSettings({
      outlookUnreadBadgeSettings: { settingsVersion: 1, display: {
        showUnreadOnAppIcon: value, showUnreadInTitle: false
      } }
    });
    const { display } = await store.loadSettings();
    assert.equal(display.showUnreadOnAppIcon, value ?? true);
    assert.equal(display.showUnreadInTitle, false);
  }
});
