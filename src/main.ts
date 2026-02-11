/**
 * Obsidian Plugin Template
 * ========================
 * A single-file template demonstrating every common Obsidian plugin
 * pattern. Copy this repo, rename things, and delete what you don't need.
 *
 * Patterns covered:
 *   1. Settings interface + defaults + PluginSettingTab
 *   2. Ribbon icon with toggle state
 *   3. Command palette entries
 *   4. Vault events (modify, create, delete, rename)
 *   5. Frontmatter read & write (metadataCache + processFrontMatter)
 *   6. HTTP requests via requestUrl (no fetch / no npm packages)
 *   7. File operations (read, write, create, rename, move)
 *   8. Platform detection (desktop vs mobile)
 *   9. Status bar
 *  10. Notices
 *  11. Debouncing
 *  12. Desktop-only features (child_process)
 */

import {
	App,
	Plugin,
	PluginSettingTab,
	Setting,
	Notice,
	TFile,
	TAbstractFile,
	TFolder,
	Platform,
	requestUrl,
	CachedMetadata,
} from "obsidian";

// ─────────────────────────────────────────────────────────────────────
// 1. SETTINGS
// ─────────────────────────────────────────────────────────────────────

/**
 * Define every setting your plugin needs as a TypeScript interface.
 * This gives you autocomplete and type-safety everywhere you use
 * `this.settings`.
 */
interface MyPluginSettings {
	/** Example: an API key the user enters in settings. */
	apiKey: string;

	/** Example: a boolean toggle. */
	enabled: boolean;

	/** Example: a numeric value. */
	debounceMs: number;

	/** Example: a dropdown selection. */
	theme: "light" | "dark" | "auto";

	/** Example: a list of paths to ignore. */
	ignorePaths: string[];
}

/**
 * Provide sensible defaults so the plugin works out-of-the-box.
 * `Object.assign({}, DEFAULT_SETTINGS, await this.loadData())` merges
 * saved settings on top of these defaults.
 */
const DEFAULT_SETTINGS: MyPluginSettings = {
	apiKey: "",
	enabled: true,
	debounceMs: 2000,
	theme: "auto",
	ignorePaths: [".obsidian", ".git", "node_modules"],
};

// ─────────────────────────────────────────────────────────────────────
// 2. MAIN PLUGIN CLASS
// ─────────────────────────────────────────────────────────────────────

export default class MyPlugin extends Plugin {
	settings: MyPluginSettings = DEFAULT_SETTINGS;

	/**
	 * Ribbon icon element — stored so we can update its appearance.
	 * Obsidian returns it from `addRibbonIcon()`.
	 */
	private ribbonIconEl: HTMLElement | null = null;

	/** Status bar element. */
	private statusBarEl: HTMLElement | null = null;

	/** Per-file debounce timers. */
	private debounceTimers: Map<string, ReturnType<typeof setTimeout>> =
		new Map();

	/**
	 * Paths recently modified by the plugin itself.
	 * Prevents vault events from re-triggering on our own writes.
	 */
	private recentlyModifiedByUs: Set<string> = new Set();

	// ── Lifecycle ──────────────────────────────────────────────

	/**
	 * Called when the plugin is loaded (Obsidian starts or user enables it).
	 *
	 * Use this for:
	 *   - Loading saved settings
	 *   - Registering event handlers
	 *   - Adding ribbon icons, status bar items, commands
	 *   - One-time initialization
	 */
	async onload() {
		// Load settings from disk (data.json in the plugin folder)
		await this.loadSettings();

		// ── Settings Tab ──────────────────────────────────────
		// This adds a tab in Settings > Community Plugins > Your Plugin
		this.addSettingTab(new MyPluginSettingTab(this.app, this));

		// ── Ribbon Icon ───────────────────────────────────────
		// Adds a clickable icon to the left sidebar.
		// Full icon list: https://lucide.dev (Obsidian uses Lucide icons)
		this.ribbonIconEl = this.addRibbonIcon(
			"bot", // Lucide icon name
			"My Plugin", // Tooltip on hover
			() => {
				// Click handler — toggle enabled state as an example
				this.settings.enabled = !this.settings.enabled;
				this.saveSettings();
				this.updateRibbonIcon();
				new Notice(
					`Plugin ${this.settings.enabled ? "enabled" : "disabled"}`
				);
			}
		);
		this.updateRibbonIcon();

		// ── Status Bar ────────────────────────────────────────
		// Adds a small text area at the bottom of the Obsidian window.
		// Only visible on desktop.
		this.statusBarEl = this.addStatusBarItem();
		this.updateStatusBar("ready");

		// ── Vault Events ──────────────────────────────────────
		// `this.registerEvent()` ensures automatic cleanup on unload.
		// Obsidian fires these for ANY file type, so filter in handlers.
		this.registerEvent(
			this.app.vault.on("modify", (file) => {
				if (file instanceof TFile) this.onFileModified(file);
			})
		);

		this.registerEvent(
			this.app.vault.on("create", (file) => {
				if (file instanceof TFile) this.onFileCreated(file);
			})
		);

		this.registerEvent(
			this.app.vault.on("delete", (file) => {
				if (file instanceof TFile) this.onFileDeleted(file);
			})
		);

		this.registerEvent(
			this.app.vault.on("rename", (file, oldPath) => {
				if (file instanceof TFile)
					this.onFileRenamed(file, oldPath);
			})
		);

		// ── Commands ──────────────────────────────────────────
		// These appear in the Command Palette (Ctrl/Cmd+P).

		// Simple command (no editor needed)
		this.addCommand({
			id: "do-something",
			name: "Do something cool",
			callback: () => {
				new Notice("Did something cool!");
			},
		});

		// Editor command (requires an open editor)
		this.addCommand({
			id: "process-current-file",
			name: "Process current file",
			editorCallback: (editor, view) => {
				if (view.file) {
					new Notice(`Processing: ${view.file.basename}`);
					// Do something with the file...
				}
			},
		});

		console.log("My Plugin loaded");
	}

	/**
	 * Called when the plugin is disabled or Obsidian closes.
	 *
	 * Use this to clean up:
	 *   - Clear intervals/timeouts
	 *   - Remove DOM elements you added manually
	 *   - Close connections
	 *
	 * Note: `this.registerEvent()` handlers are auto-cleaned.
	 * Ribbon icons and status bar items are also auto-cleaned.
	 */
	onunload() {
		// Clear all debounce timers
		for (const timer of this.debounceTimers.values()) {
			clearTimeout(timer);
		}
		this.debounceTimers.clear();

		console.log("My Plugin unloaded");
	}

	// ── Settings persistence ──────────────────────────────────

	/**
	 * Load settings from Obsidian's data store.
	 *
	 * `this.loadData()` reads from `.obsidian/plugins/my-plugin/data.json`.
	 * Merging with DEFAULT_SETTINGS ensures new settings get their defaults
	 * even if the user has an older data.json.
	 */
	async loadSettings() {
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			await this.loadData()
		);
	}

	/**
	 * Save settings to disk.
	 *
	 * `this.saveData()` writes to `.obsidian/plugins/my-plugin/data.json`.
	 * Call this after any settings change.
	 */
	async saveSettings() {
		await this.saveData(this.settings);
	}

	// ── Ribbon icon state ─────────────────────────────────────

	private updateRibbonIcon() {
		if (!this.ribbonIconEl) return;
		if (this.settings.enabled) {
			this.ribbonIconEl.removeClass("my-plugin-disabled");
			this.ribbonIconEl.ariaLabel = "My Plugin (enabled)";
		} else {
			this.ribbonIconEl.addClass("my-plugin-disabled");
			this.ribbonIconEl.ariaLabel = "My Plugin (disabled)";
		}
	}

	// ── Status bar ────────────────────────────────────────────

	private updateStatusBar(status: string) {
		if (this.statusBarEl) {
			this.statusBarEl.setText(`My Plugin: ${status}`);
		}
	}

	// ── Vault event handlers ──────────────────────────────────

	/**
	 * PATTERN: Debounced file modify handler.
	 *
	 * Obsidian fires "modify" on every keystroke. Use debouncing to wait
	 * until the user pauses before doing expensive work.
	 */
	private onFileModified(file: TFile) {
		if (!this.settings.enabled) return;
		if (file.extension !== "md") return;
		if (this.shouldIgnore(file.path)) return;

		// PATTERN: Recursion guard.
		// If we just wrote to this file, skip to prevent infinite loops.
		if (this.recentlyModifiedByUs.has(file.path)) {
			this.recentlyModifiedByUs.delete(file.path);
			return;
		}

		// PATTERN: Per-file debouncing.
		// Clear any pending timer for this file, then set a new one.
		const existing = this.debounceTimers.get(file.path);
		if (existing) clearTimeout(existing);

		const timer = setTimeout(() => {
			this.debounceTimers.delete(file.path);
			this.processFile(file);
		}, this.settings.debounceMs);

		this.debounceTimers.set(file.path, timer);
	}

	private onFileCreated(file: TFile) {
		if (file.extension !== "md") return;
		console.log(`File created: ${file.path}`);
	}

	private onFileDeleted(file: TFile) {
		// Clean up any debounce timers for deleted files
		const timer = this.debounceTimers.get(file.path);
		if (timer) {
			clearTimeout(timer);
			this.debounceTimers.delete(file.path);
		}
		this.recentlyModifiedByUs.delete(file.path);
	}

	private onFileRenamed(file: TFile, oldPath: string) {
		// Migrate tracking from old path to new path
		const timer = this.debounceTimers.get(oldPath);
		if (timer) {
			clearTimeout(timer);
			this.debounceTimers.delete(oldPath);
		}
		if (this.recentlyModifiedByUs.has(oldPath)) {
			this.recentlyModifiedByUs.delete(oldPath);
			this.recentlyModifiedByUs.add(file.path);
		}
	}

	// ── Core processing ───────────────────────────────────────

	/**
	 * Example file processing pipeline.
	 * This is where your plugin's main logic goes.
	 */
	private async processFile(file: TFile) {
		this.updateStatusBar("processing...");

		try {
			// ── Read file content ─────────────────────────────
			// cachedRead() is fast (uses Obsidian's cache).
			// vault.read() always reads from disk (slower but guaranteed fresh).
			const content = await this.app.vault.cachedRead(file);

			// ── Read frontmatter ──────────────────────────────
			// PATTERN: Use metadataCache for instant, cached reads.
			// Returns null if file has no frontmatter.
			const frontmatter = this.readFrontmatter(file);

			console.log(
				`Processing ${file.path}`,
				`Content length: ${content.length}`,
				`Frontmatter keys: ${frontmatter ? Object.keys(frontmatter).join(", ") : "none"}`
			);

			// ── Write frontmatter ─────────────────────────────
			// PATTERN: Use processFrontMatter for atomic writes.
			// This handles YAML serialization and cache invalidation.
			// See writeFrontmatter() below.

			// ── Write file content ────────────────────────────
			// PATTERN: Mark as our modification BEFORE writing.
			// This sets the recursion guard so onFileModified skips it.
			// this.markAsOurModification(file.path);
			// await this.app.vault.modify(file, newContent);

			// ── Example: Make an HTTP request ─────────────────
			// See httpGet() and httpPostJson() below.

			// ── Example: Platform detection ───────────────────
			// See the Platform patterns section below.
		} catch (err) {
			console.error(`Error processing ${file.path}:`, err);
		} finally {
			this.updateStatusBar("ready");
		}
	}

	// ── Frontmatter helpers ───────────────────────────────────

	/**
	 * PATTERN: Read frontmatter via metadataCache.
	 *
	 * This is instant (no disk I/O) because Obsidian caches parsed
	 * frontmatter for every file. Returns a plain object or null.
	 *
	 * Important: the returned object includes a `position` key with
	 * line/column info. Destructure it out if you don't need it.
	 */
	readFrontmatter(file: TFile): Record<string, any> | null {
		const cache: CachedMetadata | null =
			this.app.metadataCache.getFileCache(file);
		if (!cache?.frontmatter) return null;

		// Strip the `position` metadata that Obsidian adds
		const { position, ...rest } = cache.frontmatter;
		return rest;
	}

	/**
	 * PATTERN: Write frontmatter via processFrontMatter.
	 *
	 * This is the CORRECT way to modify frontmatter in Obsidian.
	 * It handles:
	 *   - YAML parsing and serialization
	 *   - File locking (prevents concurrent writes)
	 *   - Cache invalidation (metadataCache is updated)
	 *
	 * The callback receives the frontmatter object. Mutate it directly.
	 * Return nothing — Obsidian writes the changes when the callback ends.
	 */
	async writeFrontmatter(
		file: TFile,
		updates: Record<string, any>
	): Promise<void> {
		// Mark as our modification to prevent recursion
		this.markAsOurModification(file.path);

		await this.app.fileManager.processFrontMatter(
			file,
			(frontmatter) => {
				for (const [key, value] of Object.entries(updates)) {
					if (value === null || value === undefined) {
						// Delete the key
						delete frontmatter[key];
					} else {
						frontmatter[key] = value;
					}
				}
			}
		);
	}

	// ── HTTP helpers ──────────────────────────────────────────

	/**
	 * PATTERN: HTTP GET via requestUrl.
	 *
	 * Obsidian provides `requestUrl()` which works on ALL platforms
	 * (desktop + mobile). Do NOT use `fetch()` or npm HTTP libraries.
	 *
	 * requestUrl automatically handles:
	 *   - CORS (bypassed on desktop via Electron)
	 *   - HTTPS certificate validation
	 *   - Response parsing (.json, .text, .arrayBuffer)
	 */
	async httpGet<T = any>(
		url: string,
		headers?: Record<string, string>
	): Promise<T> {
		const response = await requestUrl({
			url,
			method: "GET",
			headers: headers ?? { Accept: "application/json" },
		});
		return response.json as T;
	}

	/**
	 * PATTERN: HTTP POST with JSON body.
	 */
	async httpPostJson<T = any>(
		url: string,
		body: Record<string, any>,
		headers?: Record<string, string>
	): Promise<T> {
		const response = await requestUrl({
			url,
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				...headers,
			},
			body: JSON.stringify(body),
		});
		return response.json as T;
	}

	// ── File operation helpers ────────────────────────────────

	/**
	 * PATTERN: Create a new note in the vault.
	 *
	 * Always check if the file exists first to avoid errors.
	 * Create parent folders if needed.
	 */
	async createNote(
		path: string,
		content: string
	): Promise<TFile> {
		// Ensure parent folder exists
		const dir = path.substring(0, path.lastIndexOf("/"));
		if (dir) {
			const existing = this.app.vault.getAbstractFileByPath(dir);
			if (!existing) {
				await this.app.vault.createFolder(dir);
			}
		}

		return this.app.vault.create(path, content);
	}

	/**
	 * PATTERN: Move/rename a file.
	 *
	 * Obsidian uses `vault.rename()` for both moves and renames.
	 * The new path is the full path including the filename.
	 */
	async moveFile(file: TFile, newPath: string): Promise<void> {
		// Ensure destination folder exists
		const dir = newPath.substring(0, newPath.lastIndexOf("/"));
		if (dir) {
			const existing = this.app.vault.getAbstractFileByPath(dir);
			if (!existing) {
				await this.app.vault.createFolder(dir);
			}
		}

		this.markAsOurModification(file.path);
		await this.app.vault.rename(file, newPath);
	}

	/**
	 * PATTERN: Get all markdown files, excluding ignored paths.
	 */
	getMarkdownFiles(): TFile[] {
		return this.app.vault
			.getMarkdownFiles()
			.filter((f) => !this.shouldIgnore(f.path));
	}

	/**
	 * PATTERN: Resolve a wikilink to its target file.
	 *
	 * `getFirstLinkpathDest` handles aliases and partial paths.
	 * The second argument is the source file path for relative resolution.
	 */
	resolveLink(linkText: string, sourcePath: string = ""): TFile | null {
		return this.app.metadataCache.getFirstLinkpathDest(
			linkText,
			sourcePath
		);
	}

	// ── Platform detection ────────────────────────────────────

	/**
	 * PATTERN: Check if running on desktop.
	 *
	 * Use this to gate features that need Node.js APIs (child_process,
	 * fs, etc.) which are only available on desktop Obsidian.
	 */
	isDesktop(): boolean {
		return Platform.isDesktopApp;
	}

	/**
	 * PATTERN: Check if running on mobile (iOS/iPadOS/Android).
	 */
	isMobile(): boolean {
		return Platform.isMobile;
	}

	/**
	 * PATTERN: Execute a shell command (desktop only).
	 *
	 * Uses Node.js child_process which is only available in Electron.
	 * Always guard with Platform.isDesktopApp.
	 */
	async execCommand(command: string): Promise<string> {
		if (!Platform.isDesktopApp) {
			throw new Error("Shell commands are only available on desktop");
		}

		return new Promise((resolve, reject) => {
			const { exec } = (require as any)("child_process");
			exec(
				command,
				{ maxBuffer: 1024 * 1024 * 10, timeout: 30000 },
				(error: any, stdout: string, stderr: string) => {
					if (error) {
						reject(new Error(error.message));
						return;
					}
					resolve(stdout);
				}
			);
		});
	}

	// ── Internal helpers ──────────────────────────────────────

	/**
	 * Mark a path as recently modified by the plugin.
	 * The onFileModified handler checks this to prevent recursion.
	 */
	private markAsOurModification(path: string) {
		this.recentlyModifiedByUs.add(path);

		// Auto-clear after 10 seconds as a safety net
		setTimeout(() => {
			this.recentlyModifiedByUs.delete(path);
		}, 10000);
	}

	/**
	 * Check if a file path should be ignored based on settings.
	 */
	private shouldIgnore(path: string): boolean {
		for (const ignorePath of this.settings.ignorePaths) {
			if (path.startsWith(ignorePath)) return true;
		}
		return false;
	}
}

// ─────────────────────────────────────────────────────────────────────
// 3. SETTINGS TAB
// ─────────────────────────────────────────────────────────────────────

/**
 * PATTERN: Settings UI.
 *
 * Extends PluginSettingTab to create a settings page that appears in
 * Settings > Community Plugins > Your Plugin Name.
 *
 * Obsidian provides these input types:
 *   - addText()      → text input
 *   - addTextArea()  → multi-line text
 *   - addToggle()    → boolean switch
 *   - addDropdown()  → select dropdown
 *   - addSlider()    → numeric slider
 *   - addButton()    → clickable button
 */
class MyPluginSettingTab extends PluginSettingTab {
	plugin: MyPlugin;

	constructor(app: App, plugin: MyPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;

		// Clear previous content (called every time settings tab opens)
		containerEl.empty();

		// ── Section: API Keys ──────────────────────────────────

		containerEl.createEl("h2", { text: "API Configuration" });

		new Setting(containerEl)
			.setName("API key")
			.setDesc("Your API key for the external service")
			.addText((text) =>
				text
					.setPlaceholder("Enter your API key")
					.setValue(this.plugin.settings.apiKey)
					.onChange(async (value) => {
						this.plugin.settings.apiKey = value;
						await this.plugin.saveSettings();
					})
			);

		// ── Section: Behavior ──────────────────────────────────

		containerEl.createEl("h2", { text: "Behavior" });

		// Toggle
		new Setting(containerEl)
			.setName("Enabled")
			.setDesc("Master toggle for the plugin")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.enabled)
					.onChange(async (value) => {
						this.plugin.settings.enabled = value;
						await this.plugin.saveSettings();
					})
			);

		// Number input (text field with validation)
		new Setting(containerEl)
			.setName("Debounce (ms)")
			.setDesc(
				"Wait this long after the last edit before processing"
			)
			.addText((text) =>
				text
					.setValue(String(this.plugin.settings.debounceMs))
					.onChange(async (value) => {
						const num = parseInt(value);
						if (!isNaN(num) && num >= 500) {
							this.plugin.settings.debounceMs = num;
							await this.plugin.saveSettings();
						}
					})
			);

		// Dropdown
		new Setting(containerEl)
			.setName("Theme")
			.setDesc("Choose a display theme")
			.addDropdown((dropdown) =>
				dropdown
					.addOption("auto", "Auto")
					.addOption("light", "Light")
					.addOption("dark", "Dark")
					.setValue(this.plugin.settings.theme)
					.onChange(async (value: any) => {
						this.plugin.settings.theme = value;
						await this.plugin.saveSettings();
					})
			);

		// ── Section: Paths ──────────────────────────────────────

		containerEl.createEl("h2", { text: "Ignored Paths" });

		// Text area for comma-separated list
		new Setting(containerEl)
			.setName("Ignored folders")
			.setDesc("Comma-separated list of folders to ignore")
			.addTextArea((text) =>
				text
					.setValue(
						this.plugin.settings.ignorePaths.join(", ")
					)
					.onChange(async (value) => {
						this.plugin.settings.ignorePaths = value
							.split(",")
							.map((s) => s.trim())
							.filter((s) => s.length > 0);
						await this.plugin.saveSettings();
					})
			);
	}
}
