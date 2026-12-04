import Alpine from "alpinejs";
import QRCode from "qrcode";
import { extractPlayers } from "./heroCode";
import { decryptJson, Envelope, isEnvelope, rememberPassword, tryRemembered } from "./crypt";
import { DICTS, HERO_OPTIONS, Lang, TERRAINS, TERRAIN_ICONS, Terrain } from "./i18n";

// ---------- types ----------
type Hero = {
  name: string;
  race?: string;
  class?: string;
  level?: string;
  weapon?: string;
  armour?: string;
  spell?: string;
  xp?: number;
};
type Ticket = { key?: string; title: string; terrain?: Terrain | "" };
type Category = "monsters" | "traps" | "treasures";
type Encounter = { id: number; cat: Category; text: string; hero: string; votes: number };
type Action = { text: string; owner: string };
type PrevAction = { text: string; owner?: string; done?: boolean };

type Campaign = {
  title: string;
  team?: string;
  period?: string;
  quest?: string;
  language?: Lang;
  heroes?: Hero[];
  backlog?: Ticket[];
  previousActions?: PrevAction[];
  partyXp?: number;
  timers?: Partial<Record<"heroes" | "journey" | "encounters" | "tavern", number>>;
  maxPerCategory?: number;
};

const PHASES = ["intro", "heroes", "journey", "encounters", "tavern", "closing"] as const;
type Phase = (typeof PHASES)[number];
const CATEGORIES: Category[] = ["monsters", "traps", "treasures"];
const XP_PER_QUEST = 100;

// ---------- helpers ----------
function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: state just won't survive a refresh */
  }
}
function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}
function todayDutch(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()}`;
}
function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "campaign";
}
function beep() {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "triangle";
    o.frequency.value = 660;
    g.gain.setValueAtTime(0.2, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.2);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 1.2);
  } catch {
    /* no audio */
  }
}
function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Parses pasted lines like "PLAT-12 Title", "PLAT-12<TAB>Title" or just "Title". */
export function parseTickets(text: string): Ticket[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const cols = line.split("\t").map((c) => c.trim()).filter(Boolean);
      if (cols.length >= 2 && /^[A-Z][A-Z0-9]+-\d+$/.test(cols[0])) return { key: cols[0], title: cols[1] };
      const m = line.match(/^([A-Z][A-Z0-9]+-\d+)[\s:–-]+(.+)$/);
      return m ? { key: m[1], title: m[2] } : { title: line };
    });
}

// ---------- component ----------
function tavern() {
  let timerHandle: number | undefined;

  return {
    // campaign
    campaigns: [] as { id: string; title: string; team: string }[],
    campaignId: "",
    campaign: { title: "" } as Campaign,
    loaded: false,
    loadError: "",
    locked: null as null | { id: string; env: Envelope },
    password: "",
    passwordError: false,
    unlocking: false,
    pendingImport: "",

    // ui
    lang: "nl" as Lang,
    phase: "intro" as Phase,
    phases: PHASES,
    categories: CATEGORIES,
    terrains: TERRAINS,
    present: load<boolean>("tavern.present", false),
    toast: "",
    confirmReset: false,
    showPaste: false,
    pasteText: "",
    qrUrl: "",
    importText: "",
    showImport: false,

    // timer
    timerLeft: 0,
    timerRunning: false,
    timerDone: false,

    // session state (persisted per campaign)
    heroes: [] as Hero[],
    backlog: [] as Ticket[],
    encounters: [] as Encounter[],
    prevActions: [] as PrevAction[],
    told: [] as string[],
    teller: "",
    actions: [] as Action[],
    feedback: [0, 0, 0, 0, 0] as number[],
    newEnc: { monsters: { text: "", hero: "" }, traps: { text: "", hero: "" }, treasures: { text: "", hero: "" } } as Record<
      Category,
      { text: string; hero: string }
    >,
    newAction: { text: "", owner: "" },
    nextId: 1,

    async init() {
      this.$watch("present", (v: boolean) => {
        document.body.classList.toggle("present", v);
        save("tavern.present", v);
      });
      document.body.classList.toggle("present", this.present);

      try {
        const res = await fetch("campaigns/index.json");
        this.campaigns = res.ok ? await res.json() : [];
      } catch {
        this.campaigns = [];
      }
      const params = new URLSearchParams(location.search);
      const wanted = params.get("c");
      const id =
        (wanted && this.campaigns.some((c) => c.id === wanted) && wanted) ||
        this.campaigns[0]?.id ||
        "example";
      await this.loadCampaign(id);

      const p = params.get("phase") as Phase | null;
      if (p && PHASES.includes(p)) this.phase = p;

      // opened via a player's link: bring their hero (and loot) into this campaign,
      // right away or as soon as the campaign is unlocked
      if (location.hash.includes("hero=")) {
        const hash = location.hash;
        history.replaceState(null, "", location.pathname + location.search);
        if (this.locked) this.pendingImport = hash;
        else this.importPlayers(hash);
      }
    },

    // ---------- i18n ----------
    t(key: string, vars: Record<string, string | number> = {}): string {
      let s = DICTS[this.lang][key] ?? DICTS.en[key] ?? key;
      for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
      return s;
    },
    setLang(l: Lang) {
      this.lang = l;
      save("tavern.lang", l);
      document.documentElement.lang = l;
      this.updateQr();
    },
    options(field: string): string[] {
      return HERO_OPTIONS[this.lang][field] ?? [];
    },

    // ---------- campaign + persistence ----------
    storageKey(): string {
      return `tavern.state.${this.campaignId}`;
    },

    async loadCampaign(id: string) {
      this.loadError = "";
      let campaign: Campaign = { title: "Tavern Retro" };
      try {
        const res = await fetch(`campaigns/${id}.json`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const raw = await res.json();
        if (isEnvelope(raw)) {
          const opened = await tryRemembered<Campaign>(raw);
          if (!opened) {
            this.locked = { id, env: raw };
            this.password = "";
            this.passwordError = false;
            return;
          }
          campaign = opened;
        } else {
          campaign = raw as Campaign;
        }
      } catch (err) {
        this.loadError = `campaigns/${id}.json: ${(err as Error).message}`;
      }
      this.applyCampaign(id, campaign);
    },

    async unlock() {
      if (!this.locked || !this.password) return;
      this.unlocking = true;
      try {
        const campaign = await decryptJson<Campaign>(this.locked.env, this.password);
        rememberPassword(this.password);
        const id = this.locked.id;
        this.locked = null;
        this.password = "";
        this.applyCampaign(id, campaign);
      } catch {
        this.passwordError = true;
      } finally {
        this.unlocking = false;
      }
    },

    applyCampaign(id: string, campaign: Campaign) {
      this.campaign = campaign;
      this.campaignId = id;
      this.lang = load<Lang>("tavern.lang", this.campaign.language ?? "nl");
      document.documentElement.lang = this.lang;

      const saved = load<any>(this.storageKey(), null);
      const c = this.campaign;
      this.heroes = saved?.heroes ?? (c.heroes ?? []).map((h) => ({ ...h }));
      this.backlog = saved?.backlog ?? (c.backlog ?? []).map((t) => ({ ...t, terrain: t.terrain ?? "" }));
      this.prevActions = saved?.prevActions ?? (c.previousActions ?? []).map((a) => ({ ...a, done: !!a.done }));
      this.encounters = saved?.encounters ?? [];
      this.told = saved?.told ?? [];
      this.teller = saved?.teller ?? "";
      this.actions = saved?.actions ?? [];
      this.feedback = saved?.feedback ?? [0, 0, 0, 0, 0];
      this.nextId = saved?.nextId ?? 1;
      this.phase = saved?.phase ?? "intro";
      this.loaded = true;
      this.updateQr();
      if (this.pendingImport) {
        const pending = this.pendingImport;
        this.pendingImport = "";
        setTimeout(() => this.importPlayers(pending));
      }

      const url = new URL(location.href);
      url.searchParams.set("c", id);
      url.searchParams.delete("phase");
      history.replaceState(null, "", url);
    },

    persist() {
      save(this.storageKey(), {
        heroes: this.heroes,
        backlog: this.backlog,
        prevActions: this.prevActions,
        encounters: this.encounters,
        told: this.told,
        teller: this.teller,
        actions: this.actions,
        feedback: this.feedback,
        nextId: this.nextId,
        phase: this.phase,
      });
    },

    resetSession() {
      if (!this.confirmReset) {
        this.confirmReset = true;
        setTimeout(() => (this.confirmReset = false), 3000);
        return;
      }
      this.confirmReset = false;
      try {
        localStorage.removeItem(this.storageKey());
      } catch {
        /* ignore */
      }
      this.stopTimer();
      this.loadCampaign(this.campaignId);
    },

    // ---------- navigation ----------
    phaseIndex(): number {
      return PHASES.indexOf(this.phase);
    },
    go(p: Phase) {
      this.phase = p;
      this.stopTimer();
      this.persist();
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    step(delta: number) {
      const i = Math.min(PHASES.length - 1, Math.max(0, this.phaseIndex() + delta));
      this.go(PHASES[i]);
    },
    onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement;
      if (el.closest("textarea, select, input:not([type=checkbox])") || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowRight") this.step(1);
      else if (e.key === "ArrowLeft") this.step(-1);
      else if (e.key === "p") this.present = !this.present;
      else if (e.key === "t") this.timerRunning ? this.stopTimer() : this.startTimer();
    },

    // ---------- timer ----------
    phaseMinutes(): number {
      const t = this.campaign.timers ?? {};
      return (t as any)[this.phase] ?? 0;
    },
    startTimer() {
      const mins = this.phaseMinutes();
      if (!mins) return;
      this.stopTimer();
      this.timerLeft = mins * 60;
      this.timerRunning = true;
      this.timerDone = false;
      timerHandle = window.setInterval(() => {
        this.timerLeft -= 1;
        if (this.timerLeft <= 0) {
          this.stopTimer();
          this.timerDone = true;
          beep();
        }
      }, 1000);
    },
    stopTimer() {
      if (timerHandle !== undefined) clearInterval(timerHandle);
      timerHandle = undefined;
      this.timerRunning = false;
      this.timerDone = false;
    },
    timerText(): string {
      const s = Math.max(0, this.timerLeft);
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    },

    // ---------- intro: previous quests ----------
    partyXp(): number {
      const base = this.campaign.partyXp ?? 0;
      return base + this.prevActions.filter((a) => a.done).length * XP_PER_QUEST;
    },
    toggleQuest(a: PrevAction) {
      a.done = !a.done;
      this.persist();
    },

    // ---------- heroes ----------
    addHero() {
      this.heroes.push({ name: "" });
      this.persist();
    },
    removeHero(i: number) {
      this.heroes.splice(i, 1);
      this.persist();
    },
    rollHero(h: Hero) {
      h.race = pick(this.options("race"));
      h.class = pick(this.options("class"));
      h.weapon = pick(this.options("weapon"));
      h.armour = pick(this.options("armour"));
      h.spell = pick(this.options("spell"));
      h.level = String(1 + Math.floor(Math.random() * 100));
      this.persist();
    },
    heroNames(): string[] {
      return this.heroes.map((h) => h.name.trim()).filter(Boolean);
    },
    heroLine(h: Hero): string {
      return [h.race, h.class].filter(Boolean).join(" · ");
    },

    // ---------- players on their own device ----------
    playerLink(): string {
      const url = new URL("hero.html", location.href);
      url.search = "";
      url.hash = "";
      url.searchParams.set("c", this.campaignId);
      url.searchParams.set("lang", this.lang);
      url.searchParams.set("max", String(this.max()));
      return url.toString();
    },
    updateQr() {
      QRCode.toDataURL(this.playerLink(), { margin: 1, width: 260, color: { dark: "#2b1d12", light: "#fffaf0" } })
        .then((u: string) => (this.qrUrl = u))
        .catch(() => (this.qrUrl = ""));
    },
    async copyPlayerLink() {
      try {
        await navigator.clipboard.writeText(this.playerLink());
        this.flash(this.t("copied"));
      } catch {
        prompt("", this.playerLink());
      }
    },
    importPlayers(text: string) {
      const players = extractPlayers(text);
      if (!players.length) return this.flash(this.t("import_none"));
      let heroCount = 0;
      let lootCount = 0;
      for (const { hero, loot } of players) {
        const name = hero.name.trim();
        const existing = this.heroes.find((h) => h.name.trim().toLowerCase() === name.toLowerCase());
        if (existing) Object.assign(existing, hero);
        else {
          const blank = this.heroes.find((h) => !h.name.trim());
          if (blank) Object.assign(blank, hero);
          else this.heroes.push({ ...hero });
        }
        heroCount++;
        for (const cat of CATEGORIES) {
          for (const item of loot[cat]) {
            const text = item.trim();
            if (!text) continue;
            const dup = this.encounters.some((e) => e.cat === cat && e.hero === name && e.text === text);
            if (dup || this.countFor(cat, name) >= this.max()) continue;
            this.encounters.push({ id: this.nextId++, cat, text, hero: name, votes: 0 });
            lootCount++;
          }
        }
      }
      this.importText = "";
      this.showImport = false;
      this.persist();
      this.flash(this.t("imported", { h: heroCount, e: lootCount }));
    },

    // ---------- journey ----------
    terrainIcon(t?: string): string {
      return t ? TERRAIN_ICONS[t as Terrain] : "❔";
    },
    setTerrain(ticket: Ticket, t: Terrain) {
      ticket.terrain = ticket.terrain === t ? "" : t;
      this.persist();
    },
    addPasted() {
      const items = parseTickets(this.pasteText).map((t) => ({ ...t, terrain: "" as const }));
      this.backlog.push(...items);
      this.pasteText = "";
      this.showPaste = false;
      this.persist();
    },
    removeTicket(i: number) {
      this.backlog.splice(i, 1);
      this.persist();
    },
    terrainCounts(): { t: Terrain; n: number }[] {
      return TERRAINS.map((t) => ({ t, n: this.backlog.filter((b) => b.terrain === t).length })).filter((x) => x.n);
    },

    /** Builds the journey map as an SVG string: a winding trail from camp to castle. */
    mapSvg(): string {
      const items = this.backlog;
      const n = items.length;
      const W = 1000;
      const perRow = Math.max(4, Math.min(6, Math.ceil(Math.sqrt(n + 2) * 1.6)));
      const nodes = n + 2;
      const rows = Math.ceil(nodes / perRow);
      const rowH = 150;
      const H = rows * rowH + 40;
      const pts: { x: number; y: number }[] = [];
      for (let i = 0; i < nodes; i++) {
        const row = Math.floor(i / perRow);
        let col = i % perRow;
        if (row % 2 === 1) col = perRow - 1 - col; // snake back and forth
        const x = 90 + (col * (W - 180)) / Math.max(1, perRow - 1);
        const y = 85 + row * rowH + (col % 2 ? 22 : -14);
        pts.push({ x, y });
      }
      // smooth trail
      let d = `M ${pts[0].x} ${pts[0].y}`;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        const mx = (a.x + b.x) / 2;
        d += ` Q ${mx} ${a.y} ${mx} ${(a.y + b.y) / 2} T ${b.x} ${b.y}`;
      }
      const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
      const node = (p: { x: number; y: number }, icon: string, label: string, title: string, cls = "") =>
        `<g class="map-node ${cls}" transform="translate(${p.x},${p.y})"><title>${esc(title)}</title>` +
        `<circle r="34"/><text class="map-icon" y="12">${icon}</text>` +
        `<text class="map-label" y="56">${esc(label)}</text></g>`;

      let out = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(
        this.t("journey_title"),
      )}">`;
      out += `<path class="map-trail" d="${d}"/>`;
      out += node(pts[0], "🏕️", this.t("journey_start"), this.t("journey_start"), "map-node--end");
      items.forEach((it, i) => {
        const label = it.key || (it.title.length > 14 ? it.title.slice(0, 13) + "…" : it.title);
        const terrainName = it.terrain ? this.t(`terrain_${it.terrain}`) : this.t("journey_untagged");
        out += node(pts[i + 1], this.terrainIcon(it.terrain), label, `${it.key ? it.key + ": " : ""}${it.title} (${terrainName})`, it.terrain ? "" : "map-node--todo");
      });
      out += node(pts[nodes - 1], "🏰", this.t("journey_goal"), this.campaign.quest || this.t("journey_goal"), "map-node--end");
      out += `</svg>`;
      return out;
    },

    // ---------- encounters ----------
    max(): number {
      return this.campaign.maxPerCategory ?? 3;
    },
    encountersOf(cat: Category): Encounter[] {
      return this.encounters.filter((e) => e.cat === cat);
    },
    countFor(cat: Category, hero: string): number {
      return this.encounters.filter((e) => e.cat === cat && e.hero === hero).length;
    },
    addEncounter(cat: Category) {
      const f = this.newEnc[cat];
      const text = f.text.trim();
      if (!text) return;
      if (f.hero && this.countFor(cat, f.hero) >= this.max()) {
        this.flash(this.t("enc_limit", { hero: f.hero, max: this.max(), cat: this.t(`enc_${cat}`).toLowerCase() }));
        return;
      }
      this.encounters.push({ id: this.nextId++, cat, text, hero: f.hero, votes: 0 });
      f.text = "";
      this.persist();
    },
    removeEncounter(id: number) {
      this.encounters = this.encounters.filter((e) => e.id !== id);
      this.persist();
    },
    vote(e: Encounter, delta: number) {
      e.votes = Math.max(0, e.votes + delta);
      this.persist();
    },
    rankedEncounters(): Encounter[] {
      return [...this.encounters].sort((a, b) => b.votes - a.votes);
    },
    catIcon(cat: Category): string {
      return { monsters: "🐉", traps: "🪤", treasures: "💎" }[cat];
    },

    // ---------- tavern ----------
    rollTeller() {
      const left = this.heroNames().filter((n) => !this.told.includes(n));
      if (this.teller && !this.told.includes(this.teller)) this.told.push(this.teller);
      const remaining = left.filter((n) => n !== this.teller);
      this.teller = remaining.length ? pick(remaining) : "";
      this.persist();
    },
    allTold(): boolean {
      const names = this.heroNames();
      return names.length > 0 && names.every((n) => this.told.includes(n)) && !this.teller;
    },
    addAction() {
      const text = this.newAction.text.trim();
      if (!text) return;
      this.actions.push({ text, owner: this.newAction.owner.trim() });
      this.newAction = { text: "", owner: "" };
      this.persist();
    },
    removeAction(i: number) {
      this.actions.splice(i, 1);
      this.persist();
    },

    // ---------- closing ----------
    bumpFeedback(i: number, delta: number) {
      this.feedback[i] = Math.max(0, this.feedback[i] + delta);
      this.persist();
    },
    feedbackAverage(): string {
      const total = this.feedback.reduce((s, n) => s + n, 0);
      if (!total) return "–";
      const sum = this.feedback.reduce((s, n, i) => s + n * (i + 1), 0);
      return (sum / total).toFixed(1).replace(".", this.lang === "nl" ? "," : ".");
    },

    markdown(): string {
      const c = this.campaign;
      const L: string[] = [`# ${this.t("md_title")}: ${c.title}`, ""];
      L.push(`${c.team ? c.team + " · " : ""}${c.period ? c.period + " · " : ""}${todayDutch()}`, "");
      if (c.quest) L.push(`**${this.t("intro_quest")}:** ${c.quest}`, "");

      if (this.actions.length) {
        L.push(`## ${this.t("md_actions")}`);
        for (const a of this.actions) L.push(`- [ ] ${a.text}${a.owner ? ` (${this.t("md_owner")}: ${a.owner})` : ""}`);
        L.push("");
      }
      if (this.encounters.length) {
        L.push(`## ${this.t("md_encounters")}`);
        for (const cat of CATEGORIES) {
          const list = this.encountersOf(cat).sort((a, b) => b.votes - a.votes);
          if (!list.length) continue;
          L.push(`### ${this.catIcon(cat)} ${this.t(`enc_${cat}`)}`);
          for (const e of list)
            L.push(`- ${e.text}${e.hero ? ` (${e.hero})` : ""}${e.votes ? `, ${e.votes} ${this.t("md_votes")}` : ""}`);
        }
        L.push("");
      }
      if (this.backlog.length) {
        L.push(`## ${this.t("md_journey")}`);
        for (const b of this.backlog)
          L.push(`- ${this.terrainIcon(b.terrain)} ${b.key ? b.key + " " : ""}${b.title}${b.terrain ? ` (${this.t(`terrain_${b.terrain}`)})` : ""}`);
        L.push("");
      }
      const heroes = this.heroes.filter((h) => h.name.trim());
      if (heroes.length) {
        L.push(`## ${this.t("md_heroes")}`);
        for (const h of heroes) L.push(`- **${h.name}**${this.heroLine(h) ? `: ${this.heroLine(h)}` : ""}${h.spell ? `, ${h.spell}` : ""}`);
        L.push("");
      }
      if (this.feedback.some((n) => n)) L.push(`## ${this.t("md_feedback")}`, `${this.feedbackAverage()} / 5`, "");
      return L.join("\n");
    },

    async copyReport() {
      try {
        await navigator.clipboard.writeText(this.markdown());
        this.flash(this.t("copied"));
      } catch {
        this.downloadReport();
      }
    },
    downloadReport() {
      download(`retro-${slug(this.campaign.title)}-${todayDutch()}.md`, this.markdown(), "text/markdown");
      this.flash(this.t("downloaded"));
    },

    /** Next campaign file: same team and heroes, this retro's actions become the previous quests. */
    exportCampaign() {
      const c = this.campaign;
      const next: Campaign = {
        title: c.title,
        team: c.team,
        period: c.period,
        quest: c.quest,
        language: this.lang,
        heroes: this.heroes.filter((h) => h.name.trim()),
        backlog: [],
        previousActions: this.actions.map((a) => ({ text: a.text, owner: a.owner })),
        partyXp: this.partyXp(),
        timers: c.timers,
        maxPerCategory: c.maxPerCategory,
      };
      download(`${slug(c.team || c.title)}-next.json`, JSON.stringify(next, null, 2) + "\n", "application/json");
      this.flash(this.t("downloaded"));
    },

    flash(msg: string) {
      this.toast = msg;
      setTimeout(() => {
        if (this.toast === msg) this.toast = "";
      }, 2500);
    },
  };
}

(window as any).Alpine = Alpine;
Alpine.data("tavern", tavern);
Alpine.start();
