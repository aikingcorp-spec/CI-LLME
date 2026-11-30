import { describe, expect, it } from "vitest";
import {
  recognitionLocaleTag,
  speechLocaleTag,
  supportedSpeechTag,
} from "../calls/speech-locale.js";
import { filterComposerMentionTargets } from "../composer/composer-mentions.js";
import { everyoneWords, mentionSpans } from "../composer/group-mentions.js";
import {
  replyLanguageForSavedLocale,
  serverCopyLocale,
  translateServerCopy,
} from "./server-locale.js";
import { APP_LOCALE_LABELS, matchUiLocale } from "./ui-locale.js";

describe("VNBot 0.5.1 Vietnamese names, diacritics, and locale scenarios", () => {
  const members = [
    { kind: "bot" as const, name: "Nguyễn Minh Anh" },
    { kind: "bot" as const, name: "Trần Quốc Bảo" },
    { kind: "bot" as const, name: "Lê Hoàng Phúc" },
    { kind: "bot" as const, name: "Phạm Thị Ngọc" },
    { kind: "bot" as const, name: "Đặng Thị Hương" },
    { kind: "bot" as const, name: "Trợ lý Kế toán" },
    {
      kind: "everyone" as const,
      name: "everyone",
      aliases: ["everyone", "all", "tất cả", "mọi người"],
    },
  ];

  it("matches Vietnamese personal and bot names with accent-insensitive and NFD queries", () => {
    const names = (query: string) =>
      filterComposerMentionTargets(members, query).map((item) => item.name);

    expect(names("nguyen")).toEqual(["Nguyễn Minh Anh"]);
    expect(names("quoc bao")).toEqual(["Trần Quốc Bảo"]);
    expect(names("hoang phuc")).toEqual(["Lê Hoàng Phúc"]);
    expect(names("thi ngoc")).toEqual(["Phạm Thị Ngọc"]);
    expect(names("huong")).toEqual(["Đặng Thị Hương"]);
    expect(names("đang")).toEqual(["Đặng Thị Hương"]);
    expect(names("ke toan")).toEqual(["Trợ lý Kế toán"]);

    // Decomposed NFD input from Vietnamese IMEs matches composed NFC names.
    expect(names("nguyễn".normalize("NFD"))).toEqual(["Nguyễn Minh Anh"]);
    expect(names("mọi".normalize("NFD"))).toEqual(["everyone"]);
    expect(names("tat ca")).toEqual(["everyone"]);

    // Negative case: unrelated query matches no member.
    expect(names("khong khop ten nao")).toEqual([]);
  });

  it("resolves Vietnamese @tất cả and @mọi người mentions in both NFC and NFD forms", () => {
    const everyone = everyoneWords(["Nguyễn Minh Anh", "Trần Quốc Bảo"]);
    expect(everyone).toContain("tất cả");
    expect(everyone).toContain("mọi người");

    const nfcSpans = mentionSpans("Nhờ @tất cả và @mọi người xem báo cáo nhé", [
      "Nguyễn Minh Anh",
      ...everyone,
    ]);
    expect(nfcSpans.map((span) => span.name)).toEqual(["tất cả", "mọi người"]);

    const nfdText = "Nhờ @tất cả xem giúp @Nguyễn Minh Anh".normalize("NFD");
    const nfdSpans = mentionSpans(nfdText, ["Nguyễn Minh Anh".normalize("NFD"), ...everyone]);
    expect(nfdSpans.length).toBeGreaterThanOrEqual(1);
    expect(nfdSpans[0]?.name.normalize("NFC")).toBe("tất cả");

    // Negative case: a member literally named "Tất cả" claims the word instead of everyone.
    const claimed = everyoneWords(["Tất cả", "Nguyễn Minh Anh"]);
    expect(claimed.map((w) => w.normalize("NFC"))).not.toContain("tất cả");
    expect(claimed).toContain("mọi người");
  });

  it("maps Vietnamese UI and speech recognition tags to vi-VN", () => {
    expect(APP_LOCALE_LABELS.vi).toBe("Tiếng Việt");
    expect(matchUiLocale("vi-VN", ["vi", "en"])).toBe("vi");
    expect(speechLocaleTag("vi")).toBe("vi-VN");
    expect(recognitionLocaleTag("vi", "vi-VN")).toBe("vi-VN");
    // Vietnamese UI ignores mismatched English browser tags and keeps vi-VN.
    expect(recognitionLocaleTag("vi", "en-US")).toBe("vi-VN");
    expect(supportedSpeechTag("vi-VN", ["en-US", "vi-VN"])).toBe("vi-VN");
  });

  it("defaults missing or invalid server locales to Vietnamese and respects saved en/other locales", () => {
    expect(serverCopyLocale(null)).toBe("vi");
    expect(serverCopyLocale(undefined)).toBe("vi");
    expect(serverCopyLocale("invalid")).toBe("vi");
    expect(serverCopyLocale("vi")).toBe("vi");
    expect(serverCopyLocale("en")).toBe("en");
    expect(serverCopyLocale("ja")).toBe("ja");
    expect(replyLanguageForSavedLocale(null)).toBe("vi");
    expect(replyLanguageForSavedLocale("en")).toBe("en");
    expect(replyLanguageForSavedLocale("ja")).toBeUndefined();

    const catalogs = {
      vi: { "Move from another assistant": "Chuyển từ trợ lý khác" },
    };
    expect(translateServerCopy(null, catalogs, "Move from another assistant")).toBe(
      "Chuyển từ trợ lý khác",
    );
    expect(translateServerCopy("vi", catalogs, "Move from another assistant")).toBe(
      "Chuyển từ trợ lý khác",
    );
    expect(translateServerCopy("en", catalogs, "Move from another assistant")).toBe(
      "Move from another assistant",
    );
    expect(translateServerCopy("ja", catalogs, "Move from another assistant")).toBe(
      "Move from another assistant",
    );
  });
});
