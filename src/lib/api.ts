import { invoke } from "@tauri-apps/api/core";
import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";

/** Coalesces simultaneous identical read IPCs (e.g. Home boot) without holding stale data. */
const inFlight = new Map<string, Promise<unknown>>();
function dedupInFlight<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = fn().finally(() => {
    if (inFlight.get(key) === promise) inFlight.delete(key);
  });
  inFlight.set(key, promise);
  return promise;
}
import type {
  TorrentCacheInfo,
  TorrentResolved,
  AccountStatus,
  MfaEnrollment,
  SyncReport,
  AddonInfo,
  ImportedAddon,
  TorrentStatus,
  AddonMeta,
  AddonMetaFull,
  LocalizedInfo,
  AddonStream,
  BrowseArgs,
  ChannelGroup,
  ChannelPage,
  ChannelQuery,
  DiscordStatus,
  EpgNow,
  IptvSource,
  IptvSourceInput,
  IptvStatus,
  Programme,
  Reminder,
  XtreamAccount,
  HomeData,
  UpdateCheck,
  UpdatePrefs,
  UpdateProgress,
  Library,
  LocalProfile,
  MediaSegment,
  Movie,
  OnlineSubtitle,
  PlayerState,
  SubtitleQuery,
  ProfilePatch,
  PublicInfo,
  PublicUser,
  LibraryEntry,
  ResumeEntry,
  SavedServer,
  Session,
  Settings,
  SettingsPatch,
  CalendarData,
  CustomList,
  ListItem,
  Person,
  PersonProfile,
  RecommendationRow,
  ParentalStatus,
  TraktDeviceCode,
  TraktImportReport,
  TraktPoll,
  TraktStatus,
} from "./types";

export const api = {
  probeServer: (url: string) => invoke<PublicInfo>("probe_server", { url }),
  /** Checks a server without saving it (the "Test connection" button). */
  testServer: (url: string) => invoke<PublicInfo>("probe_server_only", { url }),
  login: (url: string, username: string, password: string) =>
    invoke<Session>("login", { url, username, password }),
  sessionRestore: () => invoke<Session | null>("session_restore"),
  /** The active session as it is now, with no side effects (a sync may have linked a server). */
  sessionCurrent: () => invoke<Session | null>("session_current"),
  savedServer: () => invoke<SavedServer | null>("saved_server"),
  listPublicUsers: (url: string) => invoke<PublicUser[]>("list_public_users", { url }),
  logout: () => invoke<void>("logout"),
  logoutServer: () => invoke<void>("logout_server"),
  // Local (online) profiles
  localProfilesList: () => invoke<LocalProfile[]>("local_profiles_list"),
  /** `parentalPin` is asked for while a profile has a parental restriction. */
  localProfileCreate: (name: string, avatar: string, pin?: string | null, parentalPin?: string | null) =>
    invoke<LocalProfile>("local_profile_create", { name, avatar, pin: pin ?? null, parentalPin: parentalPin ?? null }),
  localProfileUpdate: (id: string, patch: ProfilePatch) =>
    invoke<LocalProfile>("local_profile_update", { id, patch }),
  /** `pin`: the profile's own PIN (unless it is open); `parentalPin` when it is restricted. */
  localProfileDelete: (id: string, pin?: string | null, parentalPin?: string | null) =>
    invoke<void>("local_profile_delete", { id, pin: pin ?? null, parentalPin: parentalPin ?? null }),
  /** Opens a local profile; `pin` is required when the profile has one. */
  localProfileEnter: (id: string, pin?: string | null) =>
    invoke<Session>("local_profile_enter", { id, pin: pin ?? null }),
  /** Links a Jellyfin account to the active local profile. */
  linkServer: (url: string, username: string, password: string) =>
    invoke<Session>("link_server", { url, username, password }),
  unlinkServer: () => invoke<Session>("unlink_server"),
  /** Discover: library browse with filters. */
  browseItems: (args: BrowseArgs) => invoke<Movie[]>("browse_items", { args }),
  discordStatus: () => invoke<DiscordStatus>("discord_status"),
  getGenres: () => invoke<string[]>("get_genres"),
  getLibraries: () => invoke<Library[]>("get_libraries"),
  getHome: (library?: Library | null) => invoke<HomeData>("get_home", { library: library ?? null }),
  getItem: (id: string) => invoke<Movie>("get_item", { id }),
  getSeasons: (seriesId: string) => invoke<Movie[]>("get_seasons", { seriesId }),
  getEpisodes: (seriesId: string, seasonId: string) =>
    invoke<Movie[]>("get_episodes", { seriesId, seasonId }),
  getNextEpisode: (seriesId: string, episodeId: string) =>
    invoke<Movie | null>("get_next_episode", { seriesId, episodeId }),
  getSeriesNextUp: (seriesId: string) => invoke<Movie | null>("get_series_next_up", { seriesId }),
  searchItems: (query: string) => invoke<Movie[]>("search_items", { query }),
  personItems: (id: string) => invoke<Movie[]>("person_items", { id }),
  getSimilar: (id: string) => invoke<Movie[]>("get_similar", { id }),
  getFavorites: () => invoke<Movie[]>("get_favorites"),
  /** Resolves to the flag confirmed by the server. */
  setFavorite: (itemId: string, favorite: boolean) =>
    invoke<boolean>("set_favorite", { itemId, favorite }),
  setPlayed: (itemId: string, played: boolean) => invoke<boolean>("set_played", { itemId, played }),
  /** Intro / recap / credits ranges; empty when unknown, never throws on the Rust side. */
  getMediaSegments: (itemId: string) => invoke<MediaSegment[]>("get_media_segments", { itemId }),
  getMediaSegmentsExternal: (imdb: string, season: number, episode: number) =>
    invoke<MediaSegment[]>("get_media_segments_external", { imdb, season, episode }),
  // Stremio addons
  addonsList: () => dedupInFlight("addons_list", () => invoke<AddonInfo[]>("addons_list")),
  /** Whitelisted mpv properties: sub-delay, audio-delay, sub-scale, sub-color, sub-background… */
  playerSetProp: (name: string, value: unknown) => invoke<void>("player_set_prop", { name, value }),
  playerProps: () => invoke<Record<string, unknown>>("player_props"),
  playerSubAddText: (name: string, content: string) => invoke<void>("player_sub_add_text", { name, content }),
  torrentStatus: (infoHash: string) => invoke<TorrentStatus>("torrent_status", { infoHash }),
  addonAdd: (url: string) => invoke<AddonInfo>("addon_add", { url }),
  /** Addons of a Stremio account (the password goes to Stremio only, never stored). */
  stremioAddons: (email: string, password: string) =>
    invoke<ImportedAddon[]>("stremio_addons", { email, password }),
  addonRemove: (url: string) => invoke<void>("addon_remove", { url }),
  addonCatalog: (args: {
    addonUrl: string;
    type: string;
    id: string;
    search?: string;
    genre?: string;
    skip?: number;
  }) =>
    args.search
      ? invoke<AddonMeta[]>("addon_catalog", { args })
      : dedupInFlight(
          `addon_catalog:${args.addonUrl}|${args.type}|${args.id}|${args.genre ?? ""}|${args.skip ?? 0}`,
          () => invoke<AddonMeta[]>("addon_catalog", { args }),
        ),
  addonMeta: (type: string, id: string) => invoke<AddonMetaFull>("addon_meta", { kind: type, id }),
  /** Overview and trailers of a title in `lang` (a TMDB tag), tried with each of its ids. */
  localizedInfo: (type: "movie" | "series", ids: string[], lang: string) =>
    invoke<LocalizedInfo | null>("localized_info", { kind: type, ids, lang }),
  /** Poster-card metadata of several titles at once (a collection names them only). */
  addonMetas: (type: string, ids: string[]) => invoke<AddonMeta[]>("addon_metas", { args: { kind: type, ids } }),
  addonStreams: (type: string, id: string) =>
    invoke<AddonStream[]>("addon_streams", { kind: type, id }),
  addonProgressList: () => dedupInFlight("addon_progress_list", () => invoke<ResumeEntry[]>("addon_progress_list")),
  addonProgressRemove: (key: string) => invoke<void>("addon_progress_remove", { key }),
  addonLibraryList: () => invoke<LibraryEntry[]>("addon_library_list"),
  /** Saves or clears "in my list" / "watched" for an online title; returns the whole list. */
  addonLibrarySet: (args: {
    entry: Omit<LibraryEntry, "saved" | "watched" | "updatedMs">;
    saved?: boolean;
    watched?: boolean;
  }) => invoke<LibraryEntry[]>("addon_library_set", { args }),
  /** Plays an online stream; `entry` identifies the title for the local progress. */
  playerStartUrl: (args: {
    url: string;
    title: string;
    headers: [string, string][];
    startSeconds?: number;
    entry: Omit<ResumeEntry, "positionSeconds" | "durationSeconds" | "updatedMs">;
    /** For Discord: release year and the number of episodes in the season. */
    year?: number | null;
    episodeCount?: number | null;
  }) => invoke<PlayerState>("player_start_url", { args }),
  /** Plays a file from disk in mpv. `title` is optional; the file name is used otherwise. */
  playerStartFile: (args: { path: string; title?: string }) => invoke<PlayerState>("player_start_file", { args }),
  /** System file dialog. `null` when the user cancels. */
  playerPickFile: (args: { title: string; videoLabel: string; audioLabel: string; initialDir?: string }) =>
    invoke<string | null>("player_pick_file", { args }),
  /** A bare torrent from an addon becomes a local URL (waits for its file list). */
  torrentResolve: (args: { infoHash: string; fileIdx: number | null; sources: string[] }) =>
    invoke<TorrentResolved>("torrent_resolve", { args }),
  torrentCacheInfo: () => invoke<TorrentCacheInfo>("torrent_cache_info"),
  torrentCacheClear: () => invoke<TorrentCacheInfo>("torrent_cache_clear"),
  /** Pauses every torrent nobody is watching (the switch went off). */
  torrentPauseAll: () => invoke<void>("torrent_pause_all"),
  /** Every configured addon, switched-off ones included (Settings). */
  addonsAll: () => invoke<AddonInfo[]>("addons_all"),
  playerStart: (args: {
    itemId: string;
    title: string;
    startSeconds?: number;
    mediaSourceId?: string | null;
  }) => invoke<PlayerState>("player_start", { args }),
  /** `switching`: another item starts right away (keeps fullscreen and the overlay). */
  playerStop: (switching = false) => invoke<void>("player_stop", { switching }),
  playerTogglePause: () => invoke<void>("player_toggle_pause"),
  playerSeek: (seconds: number, relative: boolean, fast = false) =>
    invoke<void>("player_seek", { seconds, relative, fast }),
  playerSetSpeed: (speed: number) => invoke<number>("player_set_speed", { speed }),
  playerSetAspect: (mode: string) => invoke<void>("player_set_aspect", { mode }),
  playerSetVolume: (volume: number) => invoke<number>("player_set_volume", { volume }),
  playerSetMute: (mute: boolean) => invoke<void>("player_set_mute", { mute }),
  playerSetTrack: (kind: string, id: number) =>
    invoke<void>("player_set_track", { kind, id }),
  playerState: () => invoke<PlayerState>("player_state"),
  onPlayerState: (handler: (state: PlayerState) => void): Promise<UnlistenFn> =>
    listen<PlayerState>("player://state", (event) => handler(event.payload)),
  onPlayerHotkey: (handler: (key: string) => void): Promise<UnlistenFn> =>
    listen<string>("player://hotkey", (event) => handler(event.payload)),
  playerSetFullscreen: (fullscreen: boolean) =>
    invoke<void>("player_set_fullscreen", { fullscreen }),
  openPlayer: (movie: Movie) => invoke<void>("player_overlay_open", { movie }),
  playerOverlayCurrent: () => invoke<Movie | null>("player_overlay_current"),
  onPlayerOpen: (handler: (movie: Movie) => void): Promise<UnlistenFn> =>
    listen<Movie>("player://open", (event) => handler(event.payload)),
  /** Overlay → main: play this item next (next episode). */
  playNext: (movie: Movie) => emit("player://next", movie),
  onPlayerNext: (handler: (movie: Movie) => void): Promise<UnlistenFn> =>
    listen<Movie>("player://next", (event) => handler(event.payload)),
  exitPlayer: () => emit("player://exit"),
  onPlayerExit: (handler: () => void): Promise<UnlistenFn> =>
    listen("player://exit", () => handler()),
  onPlayerClose: (handler: () => void): Promise<UnlistenFn> =>
    listen("player://close", () => handler()),
  // IPTV (live TV)
  iptvStatus: () => invoke<IptvStatus>("iptv_status"),
  iptvSourceSave: (input: IptvSourceInput) => invoke<IptvSource>("iptv_source_save", { input }),
  /** Imports a playlist picked with a file input (its text travels to Rust). */
  iptvSourceImport: (args: { id?: string | null; name: string; fileName: string; text: string }) =>
    invoke<IptvSource>("iptv_source_import", { id: args.id ?? null, name: args.name, fileName: args.fileName, text: args.text }),
  iptvSourceRemove: (id: string) => invoke<void>("iptv_source_remove", { id }),
  /** Downloads one source again, or every enabled one without an id. */
  iptvRefresh: (sourceId?: string | null) => invoke<void>("iptv_refresh", { sourceId: sourceId ?? null }),
  iptvXtreamCheck: (args: { url: string; username: string; password: string; userAgent?: string }) =>
    invoke<XtreamAccount>("iptv_xtream_check", { ...args, userAgent: args.userAgent ?? null }),
  iptvGroups: (sourceId?: string | null) => invoke<ChannelGroup[]>("iptv_groups", { sourceId: sourceId ?? null }),
  iptvChannels: (query: ChannelQuery) => invoke<ChannelPage>("iptv_channels", { query }),
  /** Programme on air (and the next one) for the given channel ids. */
  iptvEpgNow: (ids: string[]) => invoke<Record<string, EpgNow>>("iptv_epg_now", { ids }),
  iptvEpgChannel: (id: string) => invoke<Programme[]>("iptv_epg_channel", { id }),
  iptvFavorite: (id: string, on: boolean) => invoke<string[]>("iptv_favorite", { id, on }),
  iptvPlay: (id: string) => invoke<PlayerState>("iptv_play", { id }),
  onIptvChanged: (handler: () => void): Promise<UnlistenFn> => listen("iptv://changed", () => handler()),
  iptvReminders: () => invoke<Reminder[]>("iptv_reminders"),
  iptvReminderSet: (reminder: Reminder) => invoke<Reminder[]>("iptv_reminder_set", { reminder }),
  iptvReminderRemove: (channelId: string, start: number) =>
    invoke<Reminder[]>("iptv_reminder_remove", { channelId, start }),
  /** The reminder list changed (added, removed, announced or expired). */
  onIptvReminders: (handler: () => void): Promise<UnlistenFn> => listen("iptv://reminders", () => handler()),
  /** A programme with a reminder is about to start. */
  onIptvReminder: (handler: (reminder: Reminder) => void): Promise<UnlistenFn> =>
    listen<Reminder>("iptv://reminder", (event) => handler(event.payload)),
  /** A reminder card was answered (watched or closed) in one window: every window drops it. */
  dismissIptvReminder: (key: string) => emit("iptv://reminder-dismissed", key),
  onIptvReminderDismissed: (handler: (key: string) => void): Promise<UnlistenFn> =>
    listen<string>("iptv://reminder-dismissed", (event) => handler(event.payload)),
  /** Plays a past programme from the archive of a channel with catch-up. */
  iptvPlayCatchup: (id: string, start: number, stop: number, title: string) =>
    invoke<PlayerState>("iptv_play_catchup", { id, start, stop, title }),
  /** Mosaic of 2–4 channels; `ids` are the ones that could be opened, in cell order. */
  iptvMultiview: (ids: string[]) => invoke<{ state: PlayerState; ids: string[] }>("iptv_multiview", { ids }),
  /** Audio of the multi-view cell `index`. */
  playerMultiviewAudio: (index: number) => invoke<void>("player_multiview_audio", { index }),
  updateInfo: () => invoke<{ current: string; showNotes: boolean }>("update_info"),
  updateCheck: (force = false) => invoke<UpdateCheck>("update_check", { force }),
  updatePrefs: () => invoke<UpdatePrefs>("update_prefs"),
  updateSetAuto: (auto: boolean) => invoke<UpdatePrefs>("update_set_auto", { auto }),
  /** Empty string clears the skipped version. */
  updateSkip: (version: string) => invoke<UpdatePrefs>("update_skip", { version }),
  updateDownload: () => invoke<{ path: string; size: number }>("update_download"),
  updateInstall: (path: string) => invoke<void>("update_install", { path }),
  onUpdateProgress: (handler: (progress: UpdateProgress) => void): Promise<UnlistenFn> =>
    listen<UpdateProgress>("update://progress", (event) => handler(event.payload)),
  openExternal: (url: string) => invoke<void>("open_external", { url }),
  dismissUpdate: () => invoke<void>("dismiss_update"),
  localeGet: () => invoke<string>("locale_get"),
  localeSet: (locale: string) => invoke<void>("locale_set", { locale }),
  /** Settings of the active profile (Rust resolves the user; defaults before login). */
  settingsGet: () => invoke<Settings>("settings_get"),
  /** Deep-merges a partial patch; every window receives `settings://changed`. */
  settingsSet: (patch: SettingsPatch) => invoke<Settings>("settings_set", { patch }),
  onSettingsChanged: (handler: (settings: Settings) => void): Promise<UnlistenFn> =>
    listen<Settings>("settings://changed", (event) => handler(event.payload)),
  // ejFlix account (Supabase, driven from Rust; errors come back as "auth:<code>")
  accountStatus: () => invoke<AccountStatus>("account_status"),
  accountSignUp: (email: string, password: string, language: string) =>
    invoke<{ confirmEmail: boolean }>("account_sign_up", { email, password, language }),
  accountSignIn: (email: string, password: string) =>
    invoke<{ mfaRequired: boolean }>("account_sign_in", { email, password }),
  accountMfaVerify: (code: string) => invoke<AccountStatus>("account_mfa_verify", { code }),
  accountMfaEnroll: () => invoke<MfaEnrollment>("account_mfa_enroll"),
  accountMfaConfirm: (factorId: string, code: string) =>
    invoke<AccountStatus>("account_mfa_confirm", { factorId, code }),
  accountMfaDisable: (code: string) => invoke<AccountStatus>("account_mfa_disable", { code }),
  accountResendConfirmation: (email: string) => invoke<void>("account_resend_confirmation", { email }),
  accountResetPassword: (email: string, language: string) =>
    invoke<void>("account_reset_password", { email, language }),
  accountSignOut: () => invoke<AccountStatus>("account_sign_out"),
  accountDelete: () => invoke<AccountStatus>("account_delete"),
  accountSetCredentials: (enabled: boolean) => invoke<AccountStatus>("account_set_credentials", { enabled }),
  accountDismissPrompt: () => invoke<void>("account_dismiss_prompt"),
  accountSyncNow: () => invoke<SyncReport>("account_sync_now"),
  onAccountChanged: (handler: (status: AccountStatus) => void): Promise<UnlistenFn> =>
    listen<AccountStatus>("account://changed", (event) => handler(event.payload)),
  /** A sync finished; `pulled` names the kinds this PC took from the account. */
  onAccountSynced: (handler: (report: SyncReport) => void): Promise<UnlistenFn> =>
    listen<SyncReport>("account://synced", (event) => handler(event.payload)),
  // --- profiles & integrations ---
  /** Checks a profile's PIN without opening it (rejects with "PIN incorrecto"). */
  localProfileCheckPin: (id: string, pin: string) => invoke<void>("local_profile_check_pin", { id, pin }),
  parentalStatus: () => invoke<ParentalStatus>("parental_status"),
  /** `pin` is the parental PIN, or the new one when none exists yet. */
  parentalSet: (pin: string, maxAge: number, hideUnrated: boolean, newPin?: string | null) =>
    invoke<ParentalStatus>("parental_set", { pin, maxAge, hideUnrated, newPin: newPin ?? null }),
  onParentalChanged: (handler: (status: ParentalStatus) => void): Promise<UnlistenFn> =>
    listen<ParentalStatus>("parental://changed", (event) => handler(event.payload)),
  traktStatus: () => invoke<TraktStatus>("trakt_status"),
  traktSetApp: (clientId: string, clientSecret: string) =>
    invoke<TraktStatus>("trakt_set_app", { clientId, clientSecret }),
  traktDeviceStart: () => invoke<TraktDeviceCode>("trakt_device_start"),
  traktDevicePoll: () => invoke<TraktPoll>("trakt_device_poll"),
  traktDisconnect: () => invoke<TraktStatus>("trakt_disconnect"),
  traktSetSyncBack: (on: boolean) => invoke<TraktStatus>("trakt_set_sync_back", { on }),
  traktImport: () => invoke<TraktImportReport>("trakt_import"),
  traktOpen: (url: string) => invoke<void>("trakt_open", { url }),
  onTraktImported: (handler: (report: TraktImportReport) => void): Promise<UnlistenFn> =>
    listen<TraktImportReport>("trakt://imported", (event) => handler(event.payload)),
  // player
  /** Subtitle ("sub") or audio delay; remembered for the title playing. Returns the value applied. */
  playerSetDelay: (kind: "sub" | "audio", seconds: number) => invoke<number>("player_set_delay", { kind, seconds }),
  playerSetNight: (on: boolean) => invoke<void>("player_set_night", { on }),
  /** Start of the credits of the file playing (for marking it watched), or null. */
  playerSetCredits: (start: number | null) => invoke<void>("player_set_credits", { start }),
  /** Mini player on/off; resolves to whether the window is fullscreen afterwards. */
  playerSetMini: (on: boolean) => invoke<boolean>("player_set_mini", { on }),
  playerMiniDrag: () => invoke<void>("player_mini_drag"),
  /** Played to the end (threshold or credits) and marked watched: a Jellyfin id or an online key. */
  onPlayerWatched: (handler: (target: { itemId?: string; key?: string }) => void): Promise<UnlistenFn> =>
    listen<{ itemId?: string; key?: string }>("player://watched", (event) => handler(event.payload)),
  opensubtitlesSearch: (query: SubtitleQuery) => invoke<OnlineSubtitle[]>("opensubtitles_search", { query }),
  /** Downloads a result and loads it into the player. */
  opensubtitlesDownload: (fileId: number) => invoke<void>("opensubtitles_download", { fileId }),
  opensubtitlesHasPassword: () => invoke<boolean>("opensubtitles_has_password"),
  opensubtitlesSetPassword: (password: string) => invoke<void>("opensubtitles_set_password", { password }),
  // Discovery: custom lists, calendar, shuffle, recommendations
  customListsGet: () => invoke<CustomList[]>("custom_lists_get"),
  customListCreate: (name: string) => invoke<CustomList[]>("custom_list_create", { name }),
  customListRename: (id: string, name: string) => invoke<CustomList[]>("custom_list_rename", { id, name }),
  customListDelete: (id: string) => invoke<CustomList[]>("custom_list_delete", { id }),
  /** Adds (`on`) or removes one title; returns every list. */
  customListSetItem: (id: string, item: Omit<ListItem, "addedMs">, on: boolean) =>
    invoke<CustomList[]>("custom_list_set_item", { id, item: { ...item, addedMs: 0 }, on }),
  /** When the calendar was last opened (ms); 0 before the first time. */
  calendarSeenGet: () => invoke<number>("calendar_seen_get"),
  calendarSeenSet: (ms: number) => invoke<void>("calendar_seen_set", { ms }),
  getItemsByIds: (ids: string[]) => invoke<Movie[]>("get_items_by_ids", { ids }),
  /** A random episode of the series (unwatched first), none of `exclude`. */
  getRandomEpisode: (seriesId: string, exclude: string[] = []) =>
    invoke<Movie | null>("get_random_episode", { seriesId, exclude }),
  getCalendar: (daysBack: number) => invoke<CalendarData>("get_calendar", { daysBack }),
  getRecommendations: () => invoke<RecommendationRow[]>("get_recommendations"),
  searchPeople: (query: string) => invoke<Person[]>("search_people", { query }),
  /** Who someone in a cast is and what they made; `from` is the IMDb id of the title it was clicked in. */
  personProfile: (args: { name: string; lang: string; from: string | null }) =>
    invoke<PersonProfile>("person_profile", { args }),
};
