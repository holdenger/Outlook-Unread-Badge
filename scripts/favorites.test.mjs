import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const content = readFileSync(new URL("../content.js", import.meta.url), "utf8");

function folder(name, signature, count, chip = String(count)) {
  const attrs = {
    "aria-level": "2",
    "data-folder-name": name.toLowerCase(),
    title: `${name} – 584 položiek (${count} neprečítaných)`
  };
  return {
    textContent: signature + name + chip,
    getAttribute: key => attrs[key] ?? null,
    querySelector: () => null,
    querySelectorAll(selector) {
      if (selector === "i.fui-Icon-font") return [...signature].map(textContent => ({ textContent }));
      if (selector === "span,div") return [{ textContent: name }, { textContent: chip }];
      return [];
    }
  };
}

// Run the content script's initial count against a small Outlook folder tree.
async function checkCount(favorites, expected, builtInRuleState = {}, folderRules = []) {
  const root = id => ({ id, getAttribute: key => key === "aria-level" ? "1" : null });
  const items = [
    root("favoritesRoot"), ...favorites,
    root("primaryMailboxRoot_test"), folder("Other", "", 9503)
  ];
  const document = {
    title: "Mail",
    documentElement: { dataset: { outlookBadgeBridgeInjected: "1" } },
    querySelector: () => null,
    querySelectorAll: selector => selector === '[role="treeitem"]' ? items : [],
    addEventListener() {}
  };
  const badges = [];
  runInNewContext(content, {
    document, navigator: { platform: "Win32" }, queueMicrotask,
    MutationObserver: class { observe() {} },
    setInterval() {},
    window: {
      location: { origin: "https://outlook.cloud.microsoft" },
      addEventListener() {},
      postMessage(message) {
        if (message.type === "SET_BADGE") badges.push(message.count);
      }
    },
    OutlookUnreadBadgeSettings: {
      defaultBuiltInRuleState: () => ({ drafts: true, deleted: true, junk: true, sent: true, archive: true }),
      subscribe() {},
      loadSettings: async () => ({ builtInRuleState, folderRules, display: { showUnreadOnAppIcon: true } })
    }
  });
  await Promise.resolve();
  assert.equal(document.title, `(${expected}) Mail`);
  assert.deepEqual(badges, [expected]);
}

const work = [
  folder("Doručená pošta", "\uEBE1\uEBE2", 1),
  folder("Odoslaná pošta", "\uEFF6\uEFF7", 0, ""),
  folder("Koncepty", "\uE7DC\uE7DD", 0, ""),
  folder("Nevyžiadaná pošta", "\uE914\uE915", 142, "[142]"),
  folder("Odstránená pošta", "\uE66C\uE66D", 85)
];

test("work Outlook excludes Junk and Deleted from both counters independently", async () => {
  await checkCount(work, 1);
  await checkCount(work, 143, { junk: false });
  await checkCount(work, 86, { deleted: false });
  await checkCount(work, 228, { junk: false, deleted: false });
});

test("exact custom rules still override icon exclusions", async () => {
  await checkCount(work, 143, {}, [{ name: "Nevyžiadaná pošta", mode: "include" }]);
  await checkCount(work, 1, { deleted: false }, [{ name: "Odstránená pošta", mode: "exclude" }]);
});

test("both Fluent icon sets work regardless of folder labels", async () => {
  const signatures = {
    drafts: ["\uE7BE\uE7BF", "\uE7DC\uE7DD"],
    deleted: ["\uE65E\uE65F", "\uE66C\uE66D"],
    junk: ["\uE8EC\uE8ED", "\uE914\uE915"],
    sent: ["\uEF98\uEF99", "\uEFF6\uEFF7"],
    archive: ["\uE080\uE081", "\uE084\uE085"]
  };
  for (const [id, pairs] of Object.entries(signatures)) {
    for (const pair of pairs) {
      const items = [folder("Custom", "\uEBE1\uEBE2", 1), folder("Localized", pair, 2)];
      await checkCount(items, 1);
      await checkCount(items, 3, { [id]: false });
    }
  }
});
