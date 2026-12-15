import { useEffect, useState } from "react";
import { Download, Loader2, Palette, Puzzle, RotateCw, Store, Trash2 } from "lucide-react";
import { useTheme } from "../hooks/useTheme";
import { listen } from "../lib/events";
import {
  AvailablePlugin,
  getSettings,
  InstalledPlugin,
  installAvailablePlugin,
  listAvailablePlugins,
  listPlugins,
  PluginPermission,
  removeTheme,
  setPluginEnabled,
  ThemeInfo,
  uninstallPlugin,
  updateSettings,
  WaitingPluginUpdate,
  waitingPluginUpdates,
} from "../lib/ipcApi";
import { accentAt, installedThemes, onThemesChanged, startThemeRegistry, themeForColors } from "../lib/themePacks";
import { ThemeCard } from "./ThemeCard";
import { ModalShell } from "../components/Modal/ModalShell";
import { MODAL_LAYER } from "../components/Modal/modalLayers";
import shell from "../settings/SettingsPage.module.css";
import { PluginCard } from "./PluginCard";
import card from "./PluginCard.module.css";
import styles from "./PluginsPage.module.css";
import { N_, t } from "../i18n";
import { localizedTitle } from "../lib/usePluginUi";

function pluginName(manifest: { name: string; names?: Record<string, string> }): string {
  return localizedTitle(manifest.name, manifest.names ?? {});
}

const PERMISSION_LABELS: Record<PluginPermission, string> = {
  tabs: N_("Read your open tabs"),
  active_tab: N_("Access the active tab"),
  storage: N_("Store data for this extension"),
  network: N_("Make network requests (not yet available)"),
  tabs_snapshot: N_("See which tabs are pinned and grouped in a window"),
  tabs_open: N_("Open tabs for you"),
  tabs_close: N_("Close the tabs it has just been shown"),
  ui: N_("Add a toolbar button, command palette entries and a page of its own"),
  legacy_stashes: N_("Read the stashed tabs the browser kept before this extension"),
  bookmarks_read: N_("Read your bookmarks (not the hidden ones)"),
  bookmarks_write: N_("Add, rename and remove bookmarks"),
  history_read: N_("Read your browsing history"),
  history_write: N_("Remove pages from your browsing history"),
  downloads_read: N_("See your downloads list"),
  downloads_control: N_("Pause, resume, cancel and remove downloads"),
  notifications: N_("Show you short messages"),
  context_menu: N_("Add items to the right-click menu of pages"),
};

const READS_YOUR_BROWSING: PluginPermission[] = [
  "tabs",
  "tabs_snapshot",
  "history_read",
  "bookmarks_read",
  "downloads_read",
  "legacy_stashes",
];

function sendsBrowsingOut(permissions: PluginPermission[]): boolean {
  return permissions.includes("network") && permissions.some((p) => READS_YOUR_BROWSING.includes(p));
}

function permissionLines(permissions: PluginPermission[]): string[] {
  return permissions.map((p) => (PERMISSION_LABELS[p] ? t(PERMISSION_LABELS[p]) : p));
}

const SECTIONS = [
  {
    id: "available",
    label: N_("Available extensions"),
    icon: Store,
    blurb: N_("Extensions you can install, and updates for the ones you already have."),
  },
  {
    id: "installed",
    label: N_("Installed extensions"),
    icon: Puzzle,
    blurb: N_("Small programs that add features to the browser and to the pages you open."),
  },
  {
    id: "themes",
    label: N_("Themes"),
    icon: Palette,
    blurb: N_("Extra looks for the browser."),
  },
];

function versionParts(v: string): number[] {
  return v
    .replace(/^v/, "")
    .split(/[-+]/)[0]
    .split(".")
    .map((p) => Number.parseInt(p, 10) || 0);
}

function isNewer(offered: string, installed: string): boolean {
  const a = versionParts(offered);
  const b = versionParts(installed);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff > 0;
  }
  return false;
}

function describeCatalogueError(message: string): string {
  return message.includes("limiting requests")
    ? t("GitHub is limiting requests right now, try again later")
    : message;
}

export function PluginsPage() {
  const { selection, customColors, setSelection, setCustomColors } = useTheme();

  const [section, setSection] = useState(SECTIONS[0].id);
  const [themes, setThemes] = useState<ThemeInfo[]>(installedThemes);
  useEffect(() => {
    startThemeRegistry();
    const sync = () => setThemes(installedThemes());
    sync();
    return onThemesChanged(sync);
  }, []);
  const activeTheme = themeForColors(selection, customColors, themes);

  function applyTheme(theme: ThemeInfo) {
    setSelection("custom");
    setCustomColors({ ...theme.palette, accent: accentAt(theme, new Date()) });
  }
  const [plugins, setPlugins] = useState<InstalledPlugin[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const [available, setAvailable] = useState<AvailablePlugin[]>([]);
  const [availableLoaded, setAvailableLoaded] = useState(false);
  const [availableError, setAvailableError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [installingRepo, setInstallingRepo] = useState<string | null>(null);

  const [waiting, setWaiting] = useState<WaitingPluginUpdate[]>([]);
  const [autoUpdate, setAutoUpdate] = useState<boolean | null>(null);

  function refresh() {
    void waitingPluginUpdates().then(setWaiting).catch(() => {});
    void listPlugins()
      .then(setPlugins)
      .catch((e) => setError(String(e)))
      .finally(() => setLoaded(true));
  }

  useEffect(refresh, []);

  // An update can arrive while this page is open.
  useEffect(() => {
    const unlisten = listen("plugin-ui-changed", refresh);
    return () => {
      void unlisten.then((off) => off());
    };
  }, []);

  useEffect(() => {
    void getSettings().then((s) => setAutoUpdate(s.updatePlugins)).catch(() => {});
  }, []);

  async function handleAutoUpdate(on: boolean) {
    setAutoUpdate(on);
    try {
      await updateSettings({ updatePlugins: on });
    } catch (e) {
      setAutoUpdate(!on);
      setError(String(e));
    }
  }

  async function loadAvailable(force: boolean) {
    setChecking(true);
    setAvailableError(null);
    try {
      setAvailable(await listAvailablePlugins(force));
    } catch (e) {
      setAvailableError(String(e));
    } finally {
      setAvailableLoaded(true);
      setChecking(false);
    }
  }

  useEffect(() => {
    listAvailablePlugins(false)
      .then(setAvailable)
      .catch((e) => setAvailableError(String(e)))
      .finally(() => setAvailableLoaded(true));
  }, []);

  async function handleInstall(repo: string, id: string, fail: (message: string) => void) {
    const wasOn = plugins.some((p) => p.manifest.id === id && p.enabled);
    setInstallingRepo(repo);
    setAvailableError(null);
    setError(null);
    try {
      const installed = await installAvailablePlugin(repo);
      refresh();
      // The new version asks for more, so it came switched off: ask now rather than leave it off unnoticed.
      if (wasOn && !installed.enabled) setConfirmingId(id);
    } catch (e) {
      fail(String(e));
    } finally {
      setInstallingRepo(null);
    }
  }

  async function confirmEnable(id: string) {
    setConfirmingId(null);
    setError(null);
    try {
      await setPluginEnabled(id, true);
    } catch (e) {
      setError(String(e));
    }
    refresh();
  }

  async function handleToggle(plugin: InstalledPlugin) {
    if (plugin.enabled) {
      try {
        await setPluginEnabled(plugin.manifest.id, false);
      } catch (e) {
        setError(String(e));
      }
      refresh();
    } else {
      setConfirmingId(plugin.manifest.id);
    }
  }

  async function handleReload(id: string) {
    setError(null);
    try {
      await setPluginEnabled(id, false);
      await setPluginEnabled(id, true);
    } catch (e) {
      setError(String(e));
    }
    refresh();
  }

  async function handleUninstall(id: string) {
    setConfirmingId(null);
    try {
      await uninstallPlugin(id);
    } catch (e) {
      setError(String(e));
    }
    refresh();
  }

  const confirming = plugins.find((p) => p.manifest.id === confirmingId);
  const current = SECTIONS.find((s) => s.id === section) ?? SECTIONS[0];

  const offers = available.filter((item) => {
    const installed = plugins.find((p) => p.manifest.id === item.manifest.id);
    return installed === undefined || isNewer(item.manifest.version, installed.manifest.version);
  });

  return (
    <div className={shell.page}>
      <nav className={shell.sidebar} aria-label={t("Add-on sections")}>
        <div className={shell.brand}>
          <Puzzle size={18} strokeWidth={2.25} className={shell.brandIcon} />
          <h1 className={shell.title}>{t("Add-ons")}</h1>
        </div>

        {SECTIONS.map((entry) => {
          const Icon = entry.icon;
          const active = entry.id === section;
          return (
            <button
              key={entry.id}
              type="button"
              aria-current={active ? "page" : undefined}
              className={active ? `${shell.navItem} ${shell.navItemActive}` : shell.navItem}
              onClick={() => setSection(entry.id)}
            >
              <Icon size={16} strokeWidth={2.25} className={shell.navIcon} />
              {t(entry.label)}
            </button>
          );
        })}
      </nav>

      <main className={shell.content} key={section}>
        <header className={shell.contentHeader}>
          <h2 className={shell.contentTitle}>{t(current.label)}</h2>
          <p className={shell.contentBlurb}>{t(current.blurb)}</p>
        </header>

        <div className={styles.body}>
          {section === "available" && (
          <section className={styles.section}>
            <div className={styles.sectionHead}>
              <button
                className={card.iconButton}
                title={t("Check again")}
                aria-label={t("Check again")}
                disabled={checking}
                onClick={() => void loadAvailable(true)}
              >
                <RotateCw size={15} strokeWidth={2.25} className={checking ? card.spin : undefined} />
              </button>
            </div>
            {availableError && <div className={styles.error}>{describeCatalogueError(availableError)}</div>}
            {availableLoaded && !availableError && offers.length === 0 && (
              <div className={styles.empty}>{t("Nothing new to install.")}</div>
            )}
            <div className={styles.list}>
              {offers.map((item) => {
                const installed = plugins.find((p) => p.manifest.id === item.manifest.id);
                const busy = installingRepo === item.repo;
                return (
                  <PluginCard
                    key={item.repo}
                    pluginId={item.manifest.id}
                    icon={item.manifest.icon}
                    offer
                    name={pluginName(item.manifest)}
                    version={item.manifest.version}
                    author={item.manifest.author}
                    description={localizedTitle(item.manifest.description, item.manifest.descriptions ?? {})}
                    permissions={permissionLines(item.manifest.permissions)}
                    actions={
                      <button
                        className={card.button}
                        disabled={busy}
                        onClick={() => void handleInstall(item.repo, item.manifest.id, setAvailableError)}
                      >
                        {busy ? (
                          <Loader2 size={14} strokeWidth={2.25} className={card.spin} />
                        ) : (
                          <Download size={14} strokeWidth={2.25} />
                        )}
                        {busy ? t("Installing…") : installed ? t("Update") : t("Install")}
                      </button>
                    }
                  />
                );
              })}
            </div>
          </section>
          )}

          {section === "installed" && (
          <section className={styles.section}>
            {error && <div className={styles.error}>{describeCatalogueError(error)}</div>}
            {autoUpdate !== null && (
              <div className={styles.autoUpdate}>
                <div>
                  <div>{t("Update extensions automatically")}</div>
                  <div className={styles.autoUpdateHint}>
                    {t("Once a day. A version that asks for new permissions waits for you.")}
                  </div>
                </div>
                <label className={card.toggle}>
                  <input
                    type="checkbox"
                    checked={autoUpdate}
                    aria-label={t("Update extensions automatically")}
                    onChange={(e) => void handleAutoUpdate(e.target.checked)}
                  />
                  <span className={card.toggleTrack} />
                </label>
              </div>
            )}
            {loaded && plugins.length === 0 && <div className={styles.empty}>{t("No extensions installed.")}</div>}
            <div className={styles.list}>
              {plugins.map((plugin) => {
                const update = waiting.find((w) => w.id === plugin.manifest.id);
                return (
                <PluginCard
                  key={plugin.manifest.id}
                  notice={update && t("Version {0} needs your permission", { 0: update.version })}
                  pluginId={plugin.manifest.id}
                  icon={plugin.manifest.icon}
                  name={pluginName(plugin.manifest)}
                  version={plugin.manifest.version}
                  author={plugin.manifest.author}
                  description={localizedTitle(plugin.manifest.description, plugin.manifest.descriptions ?? {})}
                  permissions={permissionLines(plugin.manifest.permissions)}
                  enabled={plugin.enabled}
                  actions={
                    <>
                      {update && (
                        <button
                          className={card.button}
                          disabled={installingRepo === update.repo}
                          onClick={() => void handleInstall(update.repo, update.id, setError)}
                        >
                          {installingRepo === update.repo ? t("Installing…") : t("Update")}
                        </button>
                      )}
                      {plugin.enabled && (
                        <button
                          className={card.iconButton}
                          title={t("Reload")}
                          aria-label={t("Reload")}
                          onClick={() => void handleReload(plugin.manifest.id)}
                        >
                          <RotateCw size={15} strokeWidth={2.25} />
                        </button>
                      )}
                      <label className={card.toggle}>
                        <input
                          type="checkbox"
                          checked={plugin.enabled}
                          aria-label={`${plugin.enabled ? "Disable" : "Enable"} ${pluginName(plugin.manifest)}`}
                          onChange={() => void handleToggle(plugin)}
                        />
                        <span className={card.toggleTrack} />
                      </label>
                      <button
                        className={card.iconButton}
                        title={t("Uninstall")}
                        aria-label={t("Uninstall")}
                        onClick={() => void handleUninstall(plugin.manifest.id)}
                      >
                        <Trash2 size={15} strokeWidth={2.25} />
                      </button>
                    </>
                  }
                />
                );
              })}
            </div>
          </section>
          )}

          {section === "themes" && (
            <section className={styles.section}>
              {themes.length === 0 && (
                <div className={styles.empty}>{t("No extra themes yet. They will appear here.")}</div>
              )}
              <div className={styles.themeGrid}>
                {themes.map((theme) => (
                  <ThemeCard
                    key={theme.id}
                    theme={theme}
                    active={activeTheme?.id === theme.id}
                    onApply={() => applyTheme(theme)}
                    onRemove={() => void removeTheme(theme.id)}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      </main>

      <ModalShell
        open={confirming !== undefined}
        onClose={() => setConfirmingId(null)}
        label={confirming ? t("Enable {0}?", { 0: pluginName(confirming.manifest) }) : t("Enable extension")}
        layer={MODAL_LAYER.confirm}
        className={styles.confirmCard}
      >
        {confirming && (
          <>
            <div className={styles.confirmTitle}>{t("Enable \"")}{pluginName(confirming.manifest)}"?</div>
            {sendsBrowsingOut(confirming.manifest.permissions) && (
              <div className={styles.confirmWarning} role="alert">
                {t("This extension can read your browsing data and send it to websites. Enable it only if you trust its author.")}
              </div>
            )}
            <div className={styles.confirmSubtitle}>{t("This extension will be able to:")}</div>
            <ul className={styles.confirmList}>
              {confirming.manifest.permissions.length === 0 ? (
                <li>{t("Run its content scripts and background script – no elevated permissions requested.")}</li>
              ) : (
                permissionLines(confirming.manifest.permissions).map((line) => <li key={line}>{line}</li>)
              )}
            </ul>
            <div className={styles.confirmActions}>
              <button className={styles.confirmCancel} onClick={() => setConfirmingId(null)}>
                {t("Cancel")}
              </button>
              <button className={styles.confirmAllow} onClick={() => void confirmEnable(confirming.manifest.id)}>
                {t("Enable")}
              </button>
            </div>
          </>
        )}
      </ModalShell>
    </div>
  );
}
