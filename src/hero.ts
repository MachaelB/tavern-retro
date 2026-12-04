import Alpine from "alpinejs";
import { HERO_OPTIONS, Lang } from "./i18n";
import { emptyLoot, encodeHero, Hero, Loot } from "./heroCode";

const TEXT: Record<Lang, Record<string, string>> = {
  nl: {
    title: "Maak je held",
    intro:
      "Bedenk je held voor de Tavern Retro. Kies uit de suggesties of verzin zelf iets. Geen inspiratie? Gooi de dobbelsteen.",
    name: "Je naam",
    race: "Ras",
    class: "Klasse",
    level: "Level (1-100, op je eigen schaal)",
    weapon: "Wapen",
    armour: "Harnas",
    spell: "Spreuk",
    spellPh: "Bijv. Reparus: kan alles repareren",
    roll: "Gooi voor een held",
    send: "Kopieer link voor de Dungeon Master",
    share: "Delen",
    copied: "Gekopieerd! Plak de link in de chat voor de Dungeon Master.",
    needName: "Vul eerst je naam in.",
    how: "Klaar? Kopieer de link en plak hem in de chat (Teams, Slack, mail). De Dungeon Master zet je held dan in de herberg.",
    saved: "Je held wordt op dit apparaat bewaard voor de volgende retro.",
    preview: "Zo ziet je held eruit",
    step1: "1. Je held",
    step2: "2. Monsters, vallen en schatten",
    step2help: "Wat kwam je tegen in de afgelopen sprint? Maximaal {max} per categorie. Mag je ook later invullen.",
    monsters: "🐉 Monsters: grote dingen om mee af te rekenen (stop doing)",
    traps: "🪤 Vallen: verkeerde beslissingen (start doing)",
    treasures: "💎 Schatten: wat we vonden of leerden (continue doing)",
    clearLoot: "Monsters, vallen en schatten leegmaken",
  },
  en: {
    title: "Create your hero",
    intro: "Come up with your hero for the Tavern Retro. Pick a suggestion or invent your own. No inspiration? Roll the die.",
    name: "Your name",
    race: "Race",
    class: "Class",
    level: "Level (1-100, on your own scale)",
    weapon: "Weapon",
    armour: "Armour",
    spell: "Spell",
    spellPh: "E.g. Reparus: can fix anything",
    roll: "Roll a hero",
    send: "Copy link for the Dungeon Master",
    share: "Share",
    copied: "Copied! Paste the link in the chat for the Dungeon Master.",
    needName: "Fill in your name first.",
    how: "Done? Copy the link and paste it in the chat (Teams, Slack, email). The Dungeon Master will bring your hero into the tavern.",
    saved: "Your hero is kept on this device for the next retro.",
    preview: "Your hero",
    step1: "1. Your hero",
    step2: "2. Monsters, traps and treasures",
    step2help: "What did you run into last sprint? At most {max} per category. You can also fill this in later.",
    monsters: "🐉 Monsters: big things to deal with (stop doing)",
    traps: "🪤 Traps: wrong decisions (start doing)",
    treasures: "💎 Treasures: what we found or learned (continue doing)",
    clearLoot: "Clear monsters, traps and treasures",
  },
};

const STORE = "tavern.myHero";
const LOOT_STORE = "tavern.myLoot";

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function heroPage() {
  const params = new URLSearchParams(location.search);
  const campaign = params.get("c") ?? "";
  const navLang = (navigator.language || "nl").toLowerCase().startsWith("nl") ? "nl" : "en";
  const lang = (params.get("lang") === "en" || params.get("lang") === "nl" ? params.get("lang") : navLang) as Lang;

  const max = Math.min(5, Math.max(1, Number(params.get("max")) || 3));
  let saved: Hero = { name: "" };
  // loot belongs to one retro: only restore it for the same campaign
  let loot: Loot = emptyLoot();
  try {
    saved = JSON.parse(localStorage.getItem(STORE) ?? "null") ?? saved;
    const l = JSON.parse(localStorage.getItem(LOOT_STORE) ?? "null");
    if (l && l.campaign === campaign) loot = l.loot;
  } catch {
    /* ignore */
  }
  const padded = (arr: string[]) => [...arr, ...Array(max).fill("")].slice(0, max);

  return {
    lang,
    hero: saved as Hero,
    max,
    cats: ["monsters", "traps", "treasures"] as (keyof Loot)[],
    loot: { monsters: padded(loot.monsters), traps: padded(loot.traps), treasures: padded(loot.treasures) } as Loot,
    message: "",
    canShare: typeof navigator.share === "function",
    fields: ["race", "class", "weapon", "armour"],

    t(key: string): string {
      return (TEXT[this.lang][key] ?? key).replace("{max}", String(this.max));
    },
    setLang(l: Lang) {
      this.lang = l;
      document.documentElement.lang = l;
    },
    options(field: string): string[] {
      return HERO_OPTIONS[this.lang][field] ?? [];
    },
    save() {
      try {
        localStorage.setItem(STORE, JSON.stringify(this.hero));
        localStorage.setItem(LOOT_STORE, JSON.stringify({ campaign, loot: this.loot }));
      } catch {
        /* ignore */
      }
    },
    clearLoot() {
      this.loot = { monsters: padded([]), traps: padded([]), treasures: padded([]) };
      this.save();
    },
    roll() {
      this.hero.race = pick(this.options("race"));
      this.hero.class = pick(this.options("class"));
      this.hero.weapon = pick(this.options("weapon"));
      this.hero.armour = pick(this.options("armour"));
      this.hero.spell = pick(this.options("spell"));
      this.hero.level = String(1 + Math.floor(Math.random() * 100));
      this.save();
    },
    link(): string {
      const url = new URL("./", location.href);
      if (campaign) url.searchParams.set("c", campaign);
      url.hash = `hero=${encodeHero(this.hero, this.loot)}`;
      return url.toString();
    },
    async copy() {
      if (!this.hero.name?.trim()) return (this.message = this.t("needName"));
      this.save();
      try {
        await navigator.clipboard.writeText(this.link());
        this.message = this.t("copied");
      } catch {
        prompt("", this.link());
      }
    },
    async share() {
      if (!this.hero.name?.trim()) return (this.message = this.t("needName"));
      this.save();
      try {
        await navigator.share({ title: `${this.hero.name}`, text: this.link() });
      } catch {
        /* user cancelled */
      }
    },
    line(): string {
      return [this.hero.race, this.hero.class].filter(Boolean).join(" · ");
    },
  };
}

(window as any).Alpine = Alpine;
Alpine.data("heroPage", heroPage);
Alpine.start();
