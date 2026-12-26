/* Round-only scores, layered on each viewer's existing name tag. */
import { C, text } from "./ui.js";

export function createScoreTags(label, log) {
  // Per-viewer snapshots avoid erasing a different subtitle or name style.
  const targets = new Map();
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function restore(target, entries) {
    for (const [viewer, entry] of entries) {
      try {
        const current = api.getOtherEntitySetting(viewer, target, "nameTagInfo");
        // Do not overwrite a setting someone else has changed since our write.
        if (same(current, entry.applied)) api.setOtherEntitySetting(viewer, target, "nameTagInfo", entry.original);
        entries.delete(viewer);
      } catch (error) { log("restore score nametag", error); }
    }
    if (!entries.size) targets.delete(target);
  }
  return {
    show(target, score, viewers) {
      let record = targets.get(target);
      if (!record) { record = { entries: new Map(), clearing: false }; targets.set(target, record); }
      record.clearing = false;
      for (const viewer of viewers) {
        let entry = record.entries.get(viewer);
        if (entry && entry.score === score && entry.ok) continue;
        try {
          const current = api.getOtherEntitySetting(viewer, target, "nameTagInfo");
          if (current !== null && (typeof current !== "object" || Array.isArray(current))) throw new Error("Invalid nameTagInfo");
          if (!entry || !same(current, entry.applied)) entry = { original: current, applied: null, ok: false };
          const base = entry.original || {};
          const subtitle = Array.isArray(base.subtitle) ? base.subtitle.slice() : [];
          if (subtitle.length) subtitle.push(text("  |  ", C.muted));
          subtitle.push(text(label + ": " + score, C.gold, true));
          const tag = { ...base, subtitle };
          if (!tag.content) tag.content = [text(api.getEntityName(target) || String(target), C.snow)];
          entry.applied = tag; entry.score = score; entry.ok = false;
          record.entries.set(viewer, entry); // retain for restoration if the write throws after applying
          api.setOtherEntitySetting(viewer, target, "nameTagInfo", tag);
          entry.ok = true;
        } catch (error) { log("score nametag", error); }
      }
    },
    clear(target) {
      const record = targets.get(target);
      if (record) { record.clearing = true; restore(target, record.entries); }
    },
    clearAll() { for (const target of [...targets.keys()]) this.clear(target); },
    retryClears() { for (const [target, record] of targets) if (record.clearing) restore(target, record.entries); },
    forgetViewer(viewer) {
      for (const [target, record] of targets) {
        const entry = record.entries.get(viewer);
        if (!entry) continue;
        try {
          const current = api.getOtherEntitySetting(viewer, target, "nameTagInfo");
          if (same(current, entry.applied)) api.setOtherEntitySetting(viewer, target, "nameTagInfo", entry.original);
        } catch (error) { log("restore score nametag", error); }
        record.entries.delete(viewer);
        if (!record.entries.size) targets.delete(target);
      }
    },
    forgetTarget(target) { targets.delete(target); },
  };
}
