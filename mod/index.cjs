//#region \0rolldown/runtime.js
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJSMin = (cb, mod) => () => (mod || (cb((mod = { exports: {} }).exports, mod), cb = null), mod.exports);
var __copyProps = (to, from, except, desc) => {
	if (from && typeof from === "object" || typeof from === "function") for (var keys = __getOwnPropNames(from), i = 0, n = keys.length, key; i < n; i++) {
		key = keys[i];
		if (!__hasOwnProp.call(to, key) && key !== except) __defProp(to, key, {
			get: ((k) => from[k]).bind(null, key),
			enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
		});
	}
	return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule || !__hasOwnProp.call(mod, "default") ? __defProp(target, "default", {
	value: mod,
	enumerable: true
}) : target, mod));
//#endregion
//#region sources/ytm/main/session.cjs
var require_session = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const crypto$2 = require("node:crypto");
	const SESSION_KEY = "YTM_SESSION_V1";
	const isUser = (value) => Boolean(value && typeof value.id === "string" && value.id && typeof value.nickname === "string");
	const publicAccountId = (gaiaId) => crypto$2.createHash("sha256").update(`folia-ytm:${gaiaId}`).digest("hex").slice(0, 24);
	function takeDeviceSignIn({ store, safeStorage }) {
		const sealed = store.get(SESSION_KEY);
		if (sealed === void 0) return void 0;
		let credentials;
		try {
			const value = JSON.parse(safeStorage.decryptString(Buffer.from(sealed, "base64")));
			if (typeof value?.credentials?.refresh_token === "string" && value.credentials.refresh_token) credentials = value.credentials;
		} catch {}
		store.delete(SESSION_KEY);
		return { credentials };
	}
	module.exports = {
		isUser,
		publicAccountId,
		takeDeviceSignIn,
		SESSION_KEY
	};
}));
//#endregion
//#region sources/ytm/main/trackBuffer.cjs
var require_trackBuffer = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const READ_CHUNK_BYTES = 262144;
	var TrackBuffer = class {
		constructor(total, mimeType) {
			this.total = total;
			this.mimeType = mimeType;
			this.bytes = Buffer.alloc(total);
			this.filled = 0;
			this.error = null;
			this.waiters = [];
		}
		wake() {
			for (const resolve of this.waiters.splice(0)) resolve();
		}
		push(chunk) {
			if (this.filled + chunk.length > this.total) throw new Error("Track is longer than its declared length");
			this.bytes.set(chunk, this.filled);
			this.filled += chunk.length;
			this.wake();
		}
		fail(error) {
			this.error = error instanceof Error ? error : /* @__PURE__ */ new Error("Track download failed");
			this.wake();
		}
		read(start, end) {
			let position = start;
			let cancelled = false;
			return new ReadableStream({
				pull: async (controller) => {
					while (this.filled <= position && !this.error && !cancelled) await new Promise((resolve) => this.waiters.push(resolve));
					if (cancelled) return;
					if (this.filled <= position) {
						controller.error(this.error);
						return;
					}
					const upTo = Math.min(this.filled, end + 1, position + READ_CHUNK_BYTES);
					controller.enqueue(new Uint8Array(this.bytes.subarray(position, upTo)));
					position = upTo;
					if (position > end) controller.close();
				},
				cancel: () => {
					cancelled = true;
				}
			});
		}
	};
	function createByteLru(maxBytes, onDrop = () => {}) {
		const entries = /* @__PURE__ */ new Map();
		let total = 0;
		return {
			get(key) {
				const entry = entries.get(key);
				if (!entry) return void 0;
				entries.delete(key);
				entries.set(key, entry);
				return entry.value;
			},
			set(key, value, size) {
				this.delete(key);
				entries.set(key, {
					value,
					size
				});
				total += size;
				for (const [oldKey, old] of entries) {
					if (total <= maxBytes || oldKey === key) break;
					entries.delete(oldKey);
					total -= old.size;
					onDrop(old.value);
				}
			},
			delete(key) {
				const entry = entries.get(key);
				if (!entry) return;
				entries.delete(key);
				total -= entry.size;
				onDrop(entry.value);
			},
			clear() {
				const dropped = [...entries.values()];
				entries.clear();
				total = 0;
				for (const entry of dropped) onDrop(entry.value);
			},
			keys() {
				return [...entries.keys()];
			},
			get size() {
				return entries.size;
			}
		};
	}
	module.exports = {
		TrackBuffer,
		createByteLru
	};
}));
//#endregion
//#region sources/ytm/main/tiles.cjs
var require_tiles = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const VIDEO_ID = /^[\w-]{11}$/;
	function savedStateOn(buttons) {
		const states = new Set(buttons.map((button) => button.isToggled));
		return states.size === 1 ? [...states][0] : void 0;
	}
	function likeIn(command, status) {
		if (!command || typeof command !== "object") return void 0;
		if (command.likeEndpoint?.status === status) return command.likeEndpoint;
		for (const [key, child] of Object.entries(command)) {
			const found = key === "unauthenticatedCommand" ? void 0 : likeIn(child, status);
			if (found) return found;
		}
	}
	function saveCommandOn(buttons, saved) {
		const likes = buttons.map((button) => likeIn(saved ? button.defaultServiceEndpoint : button.toggledServiceEndpoint, saved ? "LIKE" : "INDIFFERENT"));
		const like = likes[0];
		const playlistId = like?.target?.playlistId;
		if (typeof playlistId !== "string" || !playlistId || likes.some((other) => other?.target?.playlistId !== playlistId)) return void 0;
		const params = saved ? like.likeParams : like.removeLikeParams;
		return {
			playlistId,
			...typeof params === "string" && params ? { params } : {}
		};
	}
	module.exports = {
		VIDEO_ID,
		likeIn,
		saveCommandOn,
		savedStateOn
	};
}));
//#endregion
//#region sources/ytm/main/browserSignIn.cjs
var require_browserSignIn = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const childProcess = require("node:child_process");
	const fs$1 = require("node:fs");
	const path = require("node:path");
	const SIGN_IN_URL = "https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fmusic.youtube.com%2F";
	const AT_ONCE_MS = 2e3;
	const READ_LIMIT_MS = 15e3;
	const STOP_GRACE_MS = 5e3;
	const FOLDER_MARK = "folia-sign-in-folder";
	const REMOVE_LIMIT_MS = 4e3;
	const REMOVE_AGAIN_MS = 250;
	const LIST_LIMIT_MS = 1e4;
	const ENDED_LIMIT_MS = 2e3;
	const ENDED_CHECK_MS = 100;
	const LIST_ON_WINDOWS = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($env:FOLIA_SIGN_IN_FOLDER) } | ForEach-Object { [string]$_.ProcessId + [char]32 + $_.CommandLine }";
	const REGISTERED_ON_WINDOWS = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; $ErrorActionPreference = \"SilentlyContinue\"; $command = { param($key) (Get-ItemProperty -LiteralPath $key).'(default)' }; foreach ($choice in \"UserChoiceLatest\", \"UserChoice\") { $key = \"HKCU:\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\$choice\"; $id = (Get-ItemProperty -LiteralPath \"$key\\ProgId\").ProgId; if (-not $id) { $id = (Get-ItemProperty -LiteralPath $key).ProgId }; if ($id) { & $command \"Registry::HKEY_CLASSES_ROOT\\$id\\shell\\open\\command\" } }; foreach ($root in \"HKCU:\\SOFTWARE\\Clients\\StartMenuInternet\", \"HKLM:\\SOFTWARE\\Clients\\StartMenuInternet\", \"HKLM:\\SOFTWARE\\WOW6432Node\\Clients\\StartMenuInternet\") { Get-ChildItem -LiteralPath $root | ForEach-Object { & $command (Join-Path $_.PSPath \"shell\\open\\command\") } }; exit 0";
	const REGISTERED_NAMES = Object.freeze([
		"chrome.exe",
		"msedge.exe",
		"brave.exe"
	]);
	const PORTABLE_HOLD = "--portable";
	const BROWSERS = Object.freeze([
		{
			name: "Chrome",
			win: [
				"Google",
				"Chrome",
				"Application",
				"chrome.exe"
			],
			mac: "Google Chrome",
			linux: ["google-chrome", "google-chrome-stable"]
		},
		{
			name: "Edge",
			win: [
				"Microsoft",
				"Edge",
				"Application",
				"msedge.exe"
			],
			mac: "Microsoft Edge",
			linux: ["microsoft-edge", "microsoft-edge-stable"]
		},
		{
			name: "Chromium",
			win: [
				"Chromium",
				"Application",
				"chrome.exe"
			],
			mac: "Chromium",
			linux: ["chromium", "chromium-browser"]
		},
		{
			name: "Brave",
			win: [
				"BraveSoftware",
				"Brave-Browser",
				"Application",
				"brave.exe"
			],
			mac: "Brave Browser",
			linux: ["brave-browser", "brave"]
		},
		{
			name: "Chrome Beta",
			win: [
				"Google",
				"Chrome Beta",
				"Application",
				"chrome.exe"
			],
			mac: "Google Chrome Beta",
			linux: ["google-chrome-beta"]
		},
		{
			name: "Chrome Dev",
			win: [
				"Google",
				"Chrome Dev",
				"Application",
				"chrome.exe"
			],
			mac: "Google Chrome Dev",
			linux: ["google-chrome-unstable"]
		},
		{
			name: "Chrome Canary",
			win: [
				"Google",
				"Chrome SxS",
				"Application",
				"chrome.exe"
			],
			ownOnly: true,
			mac: "Google Chrome Canary",
			linux: ["google-chrome-canary"]
		},
		{
			name: "Helium",
			win: [
				"imput",
				"Helium",
				"Application",
				"chrome.exe"
			],
			mac: "Helium",
			linux: ["helium", "helium-browser"]
		}
	]);
	const REQUEST_HOST = "www.youtube.com";
	const REQUEST_PATH = "/youtubei/";
	const ACCOUNT_DOMAIN = ".youtube.com";
	const FAILURES = Object.freeze({
		"not-started": "The browser could not be started",
		exited: "The browser ended before it answered",
		timeout: "The browser did not answer in time",
		protocol: "The browser gave an answer that could not be used"
	});
	var BrowserSignInError = class extends Error {
		constructor(code) {
			super(FAILURES[code]);
			this.name = "BrowserSignInError";
			this.code = code;
		}
	};
	function browserPlaces({ platform = process.platform, env = process.env } = {}) {
		const under = (roots, place, browsers = BROWSERS) => browsers.flatMap((browser) => roots.map((root) => ({
			name: browser.name,
			file: place(root, browser)
		})));
		if (platform === "win32") {
			const place = (root, browser) => path.win32.join(root, ...browser.win);
			return [...under([...new Set([env.ProgramW6432 ?? env.ProgramFiles, env["ProgramFiles(x86)"]].filter(Boolean))], place, BROWSERS.filter((browser) => !browser.ownOnly)), ...under([env.LOCALAPPDATA].filter(Boolean), place)];
		}
		if (platform === "darwin") {
			const place = (root, browser) => path.posix.join(root, `${browser.mac}.app`, "Contents", "MacOS", browser.mac);
			return [...under(["/Applications"], place), ...under(env.HOME ? [path.posix.join(env.HOME, "Applications")] : [], place)];
		}
		const folders = (env.PATH ?? "").split(":").filter((folder) => path.posix.isAbsolute(folder));
		return BROWSERS.flatMap((browser) => browser.linux.flatMap((command) => folders.map((folder) => ({
			name: browser.name,
			file: path.posix.join(folder, command)
		}))));
	}
	function commandExecutable(command) {
		const text = String(command ?? "").trim();
		const quoted = /^"([^"]+)"/.exec(text);
		if (quoted) return quoted[1];
		return /^(.+?\.exe)(?=\s|$)/i.exec(text)?.[1] ?? null;
	}
	function registeredPlaces(commands) {
		const seen = /* @__PURE__ */ new Set();
		return commands.map(commandExecutable).filter((file) => {
			if (!file || !path.win32.isAbsolute(file) || !REGISTERED_NAMES.includes(path.win32.basename(file).toLowerCase())) return false;
			const key = path.win32.normalize(file).toLowerCase();
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		}).map((file) => ({
			name: "a browser from the registry",
			file
		}));
	}
	function browserCandidates(options) {
		return browserPlaces(options).map((place) => place.file);
	}
	const startedOn = (commandLine, dir) => [...commandLine.matchAll(/("?)--user-data-dir=("?)/g)].some((match) => {
		const rest = commandLine.slice(match.index + match[0].length);
		if (!rest.startsWith(dir)) return false;
		const after = rest.slice(dir.length);
		return match[1] || match[2] ? after.startsWith("\"") : /^(?:\s*$|\s+--)/.test(after);
	});
	async function removeFolderOnce(dir) {
		if (!(await fs$1.promises.lstat(dir).catch(() => null))?.isDirectory()) {
			await fs$1.promises.rm(dir, { force: true });
			return;
		}
		const names = await fs$1.promises.readdir(dir);
		if (!names.includes(FOLDER_MARK)) await fs$1.promises.writeFile(path.join(dir, FOLDER_MARK), "");
		const failed = (await Promise.allSettled(names.filter((name) => name !== FOLDER_MARK).map((name) => fs$1.promises.rm(path.join(dir, name), {
			recursive: true,
			force: true
		})))).find((pass) => pass.status === "rejected");
		if (failed) throw failed.reason;
		const mark = path.join(dir, FOLDER_MARK);
		await fs$1.promises.rm(mark, { force: true });
		await fs$1.promises.rmdir(dir).catch(async (error) => {
			await fs$1.promises.writeFile(mark, "").catch(() => {});
			throw error;
		});
	}
	function createPipeReader() {
		let pending = Buffer.alloc(0);
		return (chunk) => {
			const messages = [];
			pending = pending.length > 0 ? Buffer.concat([pending, chunk]) : chunk;
			for (let end = pending.indexOf(0); end !== -1; end = pending.indexOf(0)) {
				messages.push(pending.toString("utf8", 0, end));
				pending = pending.subarray(end + 1);
			}
			return messages;
		};
	}
	const isYoutubeHost = (host) => host === "youtube.com" || host.endsWith(".youtube.com");
	const keptForAnotherSite = (cookie) => {
		const site = typeof cookie.partitionKey === "string" ? cookie.partitionKey : cookie.partitionKey?.topLevelSite;
		return typeof site === "string" && site !== "" && !isYoutubeHost(site.replace(/^https?:\/\//, "").toLowerCase());
	};
	function youtubeCookies(cookies) {
		return cookies.filter((cookie) => cookie && typeof cookie.name === "string" && typeof cookie.value === "string" && typeof cookie.domain === "string" && isYoutubeHost(cookie.domain.replace(/^\./, "").toLowerCase()) && !keptForAnotherSite(cookie)).map((cookie) => ({
			name: cookie.name,
			value: cookie.value,
			domain: cookie.domain,
			path: typeof cookie.path === "string" ? cookie.path : "/"
		}));
	}
	const sentWithRequests = (cookie) => {
		const domain = cookie.domain.toLowerCase();
		const folder = cookie.path.endsWith("/") ? cookie.path : `${cookie.path}/`;
		return (domain.startsWith(".") ? `.${REQUEST_HOST}`.endsWith(domain) : domain === REQUEST_HOST) && REQUEST_PATH.startsWith(folder);
	};
	function cookieHeaderOf(cookies) {
		const chosen = /* @__PURE__ */ new Map();
		for (const cookie of cookies) {
			if (!cookie.name || !sentWithRequests(cookie)) continue;
			const held = chosen.get(cookie.name);
			if (!held || held.domain !== ACCOUNT_DOMAIN && cookie.domain === ACCOUNT_DOMAIN) chosen.set(cookie.name, cookie);
		}
		return [...chosen.values()].map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");
	}
	const isSignedIn = (cookies) => cookies.some((cookie) => cookie.name === "SAPISID" && cookie.domain === ACCOUNT_DOMAIN && cookie.value !== "");
	function createBrowserSignIn({ spawn = childProcess.spawn, exists = fs$1.existsSync, platform = process.platform, env = process.env, now = Date.now, log = (...args) => console.log(...args), warn = (...args) => console.warn(...args), mark = (dir) => {
		fs$1.mkdirSync(dir, { recursive: true });
		fs$1.writeFileSync(path.join(dir, FOLDER_MARK), "");
	}, remove = removeFolderOnce, wait = (ms) => new Promise((resolve) => {
		setTimeout(resolve, ms);
	}), execFile = childProcess.execFile, kill = (pid, signal) => process.kill(pid, signal) } = {}) {
		const fileName = (file) => (platform === "win32" ? path.win32 : path.posix).basename(file);
		const portableHold = platform === "win32" ? [PORTABLE_HOLD] : [];
		const powerShell = () => path.win32.join(env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
		const registeredBrowsers = () => new Promise((resolve) => {
			execFile(powerShell(), [
				"-NoProfile",
				"-NonInteractive",
				"-Command",
				REGISTERED_ON_WINDOWS
			], {
				windowsHide: true,
				timeout: LIST_LIMIT_MS,
				maxBuffer: 1048576
			}, (error, stdout) => {
				if (error) warn(`[Ytm] The browsers in the registry could not be read (${error?.code ?? "unknown"})`);
				resolve(registeredPlaces(String(stdout ?? "").split(/\r?\n/)));
			});
		});
		const findBrowser = async () => {
			let found = browserPlaces({
				platform,
				env
			}).find((place) => exists(place.file)) ?? null;
			if (!found && platform === "win32") found = (await registeredBrowsers()).find((place) => exists(place.file)) ?? null;
			if (found) log(`[Ytm] Sign-in can use ${found.name} (${fileName(found.file)})`);
			else warn("[Ytm] No Chrome (of any channel), Edge, Chromium, Brave or Helium was found for the sign-in, installed or registered");
			return found?.file ?? null;
		};
		const start = (browserPath, args, options) => {
			try {
				return spawn(browserPath, args, {
					shell: false,
					...options
				});
			} catch (error) {
				warn(`[Ytm] The browser could not be started (${error?.code ?? "unknown"})`);
				return null;
			}
		};
		const openSignIn = (browserPath, profileDir) => {
			const startedAt = now();
			let stopping = false;
			let ended = false;
			let force;
			let finish;
			const closed = new Promise((resolve) => {
				finish = (outcome) => {
					if (ended) return;
					ended = true;
					clearTimeout(force);
					log(`[Ytm] The sign-in browser ended after ${now() - startedAt}ms: ${outcome}`);
					resolve(outcome);
				};
			});
			let child = null;
			try {
				mark(profileDir);
				child = start(browserPath, [
					`--user-data-dir=${profileDir}`,
					"--no-first-run",
					"--no-default-browser-check",
					...portableHold,
					SIGN_IN_URL
				], {
					stdio: "ignore",
					detached: true
				});
			} catch (error) {
				warn(`[Ytm] The sign-in folder could not be marked as the app's own (${error?.code ?? "unknown"}); no browser was started`);
			}
			if (!child) {
				finish("at-once");
				return {
					closed,
					stop() {}
				};
			}
			log(`[Ytm] The sign-in window was opened with ${fileName(browserPath)}`);
			child.on("error", (error) => {
				warn(`[Ytm] The sign-in browser reported an error (${error?.code ?? "unknown"})`);
				if (child.pid === void 0) finish(stopping ? "stopped" : "at-once");
			});
			child.once("exit", () => finish(stopping ? "stopped" : now() - startedAt < AT_ONCE_MS ? "at-once" : "closed"));
			return {
				closed,
				stop() {
					if (ended || stopping) return;
					stopping = true;
					child.kill();
					force = setTimeout(() => child.kill("SIGKILL"), STOP_GRACE_MS);
					force.unref?.();
				}
			};
		};
		const readCookies = (browserPath, profileDir, { timeoutMs = READ_LIMIT_MS } = {}) => new Promise((resolve, reject) => {
			const startedAt = now();
			const refuse = (code) => {
				warn(`[Ytm] The browser profile could not be read after ${now() - startedAt}ms: ${code}`);
				reject(new BrowserSignInError(code));
			};
			const child = start(browserPath, [
				"--headless=new",
				"--remote-debugging-pipe",
				"--no-startup-window",
				`--user-data-dir=${profileDir}`,
				"--no-first-run",
				"--no-default-browser-check",
				...portableHold
			], {
				stdio: [
					"ignore",
					"ignore",
					"ignore",
					"pipe",
					"pipe"
				],
				windowsHide: true
			});
			let notStarted = () => {};
			child?.on("error", () => {
				if (child.pid === void 0) notStarted();
			});
			const toBrowser = child?.stdio?.[3];
			const fromBrowser = child?.stdio?.[4];
			if (!toBrowser || !fromBrowser) {
				child?.kill();
				refuse("not-started");
				return;
			}
			const read = createPipeReader();
			let cookies = null;
			let failure = null;
			let settled = false;
			const send = (id, method) => toBrowser.write(`${JSON.stringify({
				id,
				method
			})}\0`);
			const fail = (code) => {
				if (failure || cookies) return;
				failure = code;
				child.kill("SIGKILL");
			};
			const limit = setTimeout(() => {
				if (!cookies) {
					fail("timeout");
					return;
				}
				warn("[Ytm] The browser gave its cookies but did not close; it was ended by force");
				child.kill("SIGKILL");
			}, timeoutMs);
			const settle = () => {
				if (settled) return;
				settled = true;
				clearTimeout(limit);
				if (!cookies) {
					refuse(failure ?? "exited");
					return;
				}
				const kept = youtubeCookies(cookies);
				log(`[Ytm] The browser profile was read in ${now() - startedAt}ms: ${cookies.length} cookies, ${kept.length} of YouTube, signed in: ${isSignedIn(kept)}`);
				resolve(kept);
			};
			toBrowser.on("error", () => {});
			fromBrowser.on("error", () => {});
			fromBrowser.on("data", (chunk) => {
				for (const text of read(chunk)) {
					let message;
					try {
						message = JSON.parse(text);
					} catch {
						fail("protocol");
						return;
					}
					if (message?.id !== 1 || cookies || failure) continue;
					if (!Array.isArray(message.result?.cookies)) {
						fail("protocol");
						return;
					}
					cookies = message.result.cookies;
					send(2, "Browser.close");
				}
			});
			notStarted = () => {
				failure = "not-started";
				settle();
			};
			child.once("exit", settle);
			send(1, "Storage.getCookies");
		});
		const holdsOnlyAProfile = (dir) => {
			try {
				const names = fs$1.readdirSync(dir);
				return names.length === 0 || names.includes(FOLDER_MARK) || names.includes("Local State");
			} catch (error) {
				return error?.code === "ENOENT";
			}
		};
		const removeProfile = async (profileDir) => {
			if (!(typeof profileDir === "string" && path.isAbsolute(profileDir) && path.dirname(profileDir) !== profileDir && !profileDir.split(/[\\/]/).includes("..") && holdsOnlyAProfile(profileDir))) {
				warn("[Ytm] The browser profile was not removed: its path is not a profile folder of its own");
				return false;
			}
			const startedAt = now();
			for (let passes = 1;; passes += 1) try {
				await remove(profileDir);
				log(`[Ytm] The browser profile was removed (${passes} pass(es), ${now() - startedAt}ms)`);
				return true;
			} catch (error) {
				if (now() - startedAt + REMOVE_AGAIN_MS > REMOVE_LIMIT_MS) {
					warn(`[Ytm] The browser profile could not be removed in ${passes} pass(es) (${error?.code ?? "unknown"}); it still holds the sign-in`);
					return false;
				}
				await wait(REMOVE_AGAIN_MS);
			}
		};
		const processesNaming = (dir) => new Promise((resolve, reject) => {
			const [file, args, extra] = platform === "win32" ? [
				powerShell(),
				[
					"-NoProfile",
					"-NonInteractive",
					"-Command",
					LIST_ON_WINDOWS
				],
				{ env: {
					...env,
					FOLIA_SIGN_IN_FOLDER: dir
				} }
			] : [
				"/bin/ps",
				[
					"-axww",
					"-o",
					"pid=,command="
				],
				{}
			];
			execFile(file, args, {
				...extra,
				windowsHide: true,
				timeout: LIST_LIMIT_MS,
				maxBuffer: 33554432
			}, (error, stdout) => {
				if (error) reject(error);
				else resolve(String(stdout).split(/\r?\n/).map((line) => /^\s*(\d+)\s(.*)$/.exec(line)).filter(Boolean).map(([, pid, commandLine]) => [Number(pid), commandLine]));
			});
		});
		const endLeftBrowsers = async (profileDir) => {
			let pids;
			try {
				pids = (await processesNaming(profileDir)).filter(([, commandLine]) => startedOn(commandLine, profileDir)).map(([pid]) => pid);
			} catch (error) {
				warn(`[Ytm] The running processes could not be listed (${error?.code ?? "unknown"}); a sign-in browser an earlier run left was not looked for`);
				return true;
			}
			if (pids.length === 0) return true;
			for (const pid of pids) try {
				kill(pid, "SIGKILL");
			} catch {}
			const runs = (pid) => {
				try {
					kill(pid, 0);
					return true;
				} catch (error) {
					return error?.code !== "ESRCH";
				}
			};
			const startedAt = now();
			while (pids.some(runs)) {
				if (now() - startedAt >= ENDED_LIMIT_MS) {
					warn(`[Ytm] A sign-in browser an earlier run left could not be ended (${pids.length} process(es) were found)`);
					return false;
				}
				await wait(ENDED_CHECK_MS);
			}
			log(`[Ytm] A sign-in browser an earlier run left was ended (${pids.length} process(es)) after ${now() - startedAt}ms`);
			return true;
		};
		return {
			findBrowser,
			openSignIn,
			readCookies,
			removeProfile,
			endLeftBrowsers
		};
	}
	module.exports = {
		createBrowserSignIn,
		BrowserSignInError,
		browserCandidates,
		commandExecutable,
		cookieHeaderOf,
		registeredPlaces,
		createPipeReader,
		isSignedIn,
		youtubeCookies,
		startedOn,
		FOLDER_MARK,
		SIGN_IN_URL
	};
}));
//#endregion
//#region sources/ytm/main/errors.cjs
var require_errors = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const { BrowserSignInError } = require_browserSignIn();
	const CODES = /* @__PURE__ */ new Set([
		"auth-required",
		"unsupported",
		"unavailable",
		"not-playable",
		"region-restricted",
		"network",
		"invalid-response"
	]);
	var YtmError = class extends Error {
		constructor(code, message, detail, reason) {
			super(message);
			this.name = "YtmError";
			this.code = code;
			if (detail) this.detail = detail;
			if (reason) this.reason = reason;
		}
	};
	const ytmError = (code, message, detail, reason) => new YtmError(code, message, detail, reason);
	const SIGN_IN_REASONS = Object.freeze({
		NO_ANSWER: "no-answer",
		NO_BROWSER: "no-browser",
		FOLDER_IN_USE: "folder-in-use",
		NOT_TAKEN: "not-taken",
		ACCOUNT_MISSING: "account-missing"
	});
	const BROWSER_FAILURES = Object.freeze({
		"not-started": ["unavailable", "The browser for the YouTube Music sign-in could not be started"],
		exited: ["unavailable", "The browser for the YouTube Music sign-in ended without an answer"],
		timeout: ["unavailable", "The browser for the YouTube Music sign-in did not answer in time"],
		protocol: ["invalid-response", "The browser for the YouTube Music sign-in gave an answer that could not be used"]
	});
	function toErrorResult(error) {
		if (error instanceof YtmError && CODES.has(error.code)) return {
			ok: false,
			error: {
				code: error.code,
				message: error.message,
				...error.reason ? { reason: error.reason } : {}
			}
		};
		if (error instanceof BrowserSignInError && BROWSER_FAILURES[error.code]) {
			const [code, message] = BROWSER_FAILURES[error.code];
			return {
				ok: false,
				error: {
					code,
					message,
					reason: error.code
				}
			};
		}
		const text = `${error?.name ?? ""} ${error?.message ?? ""}`;
		if (/status code 429\b/i.test(text)) return {
			ok: false,
			error: {
				code: "network",
				message: "YouTube Music asked to wait before trying again"
			}
		};
		if (/fetch failed|net::|ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|network|socket|TimeoutError|AbortError|status code 5\d\d\b/i.test(text)) return {
			ok: false,
			error: {
				code: "network",
				message: "YouTube Music could not be reached"
			}
		};
		return {
			ok: false,
			error: {
				code: "invalid-response",
				message: "YouTube Music operation failed"
			}
		};
	}
	function describeError(error) {
		const words = String(error?.detail ?? error?.message ?? error).replace(/https?:\\*\/\\*\/\S+/gi, "<address>").replace(/(?:\b[a-z]:|\\\\[^\\/\s'"<>|?*:]+|(?=\/(?:Users|home)\/))[\\/](?:[^\\/\r\n'"<>|?*:]*[\\/])*[^\\/\s'"<>|?*:]*/gi, "<path>").replace(/[\w.~+/=%-]{32,}/g, "<long>").slice(0, 160);
		return `${toErrorResult(error).error.code} (${words})`;
	}
	module.exports = {
		BROWSER_FAILURES,
		SIGN_IN_REASONS,
		YtmError,
		describeError,
		toErrorResult,
		ytmError
	};
}));
//#endregion
//#region sources/ytm/main/audio.cjs
var require_audio = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const crypto$1 = require("node:crypto");
	const { TrackBuffer, createByteLru } = require_trackBuffer();
	const { VIDEO_ID } = require_tiles();
	const { YtmError, describeError, toErrorResult, ytmError } = require_errors();
	const YTM_AUDIO_SCHEME = "folia-ytm";
	const YTM_AUDIO_PRIVILEGED_SCHEME = {
		scheme: YTM_AUDIO_SCHEME,
		privileges: {
			standard: true,
			secure: true,
			supportFetchAPI: true,
			corsEnabled: true,
			stream: true
		}
	};
	const YTM_AUDIO_LEVELS = [
		"standard",
		"high",
		"ultra"
	];
	var NoUltraFormat = class extends YtmError {
		constructor() {
			super("not-playable", "YouTube Music offered no audio of the level ultra for this track");
		}
	};
	const MAX_ISSUED_KEYS = 512;
	const STALL_MS = 3e4;
	const PLAN_LIMIT_MS = 6e4;
	const RETRY_GAP_MS = 3e3;
	const HEAL_MS = 3e4;
	const QUIET_MS = 1e4;
	const MAX_REPLANS = 4;
	const REPLAN_WINDOW_MS = 3e5;
	const parseRangeHeader = (value, size) => {
		if (!value) return null;
		const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim());
		if (!match) return { invalid: true };
		let start = match[1] ? Number(match[1]) : null;
		let end = match[2] ? Number(match[2]) : null;
		if (start === null) {
			if (end === null || end <= 0) return { invalid: true };
			start = Math.max(size - end, 0);
			end = size - 1;
		} else end = end === null ? size - 1 : Math.min(end, size - 1);
		if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= size) return { invalid: true };
		return {
			start,
			end
		};
	};
	const schemeUrlOf = (videoId, level, key) => `${YTM_AUDIO_SCHEME}://audio/${videoId}/${level}?k=${key}`;
	function createYtmAudio({ loadPlan, urlOf = schemeUrlOf, now = Date.now, randomKey = () => crypto$1.randomBytes(16).toString("hex"), maxCacheBytes = 100663296, maxTrackBytes = 268435456, planTtlMs = 18e5, stallMs = STALL_MS, planLimitMs = PLAN_LIMIT_MS, log = (...args) => console.log(...args), warn = (...args) => console.warn(...args) }) {
		const ready = createByteLru(maxCacheBytes, (entry) => {
			entry.released = true;
			entry.stop?.();
		});
		const pending = /* @__PURE__ */ new Map();
		const keys = /* @__PURE__ */ new Map();
		const history = /* @__PURE__ */ new Map();
		const generation = /* @__PURE__ */ new Map();
		const sessionChanged = ytmError("auth-required", "YouTube Music session changed");
		let withoutUltra = /* @__PURE__ */ new WeakSet();
		const usable = (entry) => Boolean(entry) && !entry.track?.error && (entry.track !== null || now() - entry.plannedAt < planTtlMs);
		const prepare = (videoId, level, unasked) => {
			const id = `${videoId}/${level}`;
			const cached = ready.get(id);
			if (usable(cached)) return Promise.resolve(cached);
			let job = pending.get(id);
			if (!job) {
				const failed = cached?.track?.error ? cached.plan : void 0;
				const past = history.get(id);
				const replans = (past?.replans ?? []).filter((at) => now() - at < REPLAN_WINDOW_MS);
				const refuse = (why, error) => {
					if (past.told !== why) warn(`[Ytm] ${videoId} ${why}`);
					past.told = why;
					return Promise.reject(error);
				};
				if (failed && replans.length >= MAX_REPLANS) return refuse(`is left alone: ${MAX_REPLANS} new plans in ${REPLAN_WINDOW_MS / 6e4} min did not keep its download going`, ytmError("not-playable", "YouTube Music playback of this track kept breaking"));
				const since = (past?.failedAt !== void 0 && now() - past.failedAt <= QUIET_MS ? past.since : void 0) ?? (unasked ? now() : void 0);
				if (unasked && now() - since >= HEAL_MS) return refuse(`found no plan for ${HEAL_MS / 1e3}s; its URL is given up`, ytmError("unavailable", "YouTube Music did not recover in time"));
				if (unasked && past && now() - past.triedAt < RETRY_GAP_MS) return Promise.reject(ytmError("network", "YouTube Music was asked a moment ago"));
				const record = {
					triedAt: now(),
					replans,
					since
				};
				history.delete(id);
				history.set(id, record);
				while (history.size > MAX_ISSUED_KEYS) history.delete(history.keys().next().value);
				const startedIn = new Map(generation);
				job = (async () => {
					let limit;
					const plan = await Promise.race([loadPlan(videoId, failed, level), new Promise((_, reject) => {
						limit = setTimeout(() => {
							reject(ytmError("network", "YouTube Music did not answer"));
							warn(`[Ytm] ${videoId} got no plan in ${planLimitMs}ms; the wait is over`);
						}, planLimitMs);
					})]).finally(() => clearTimeout(limit));
					if (startedIn.get(plan.route) !== generation.get(plan.route)) throw sessionChanged;
					if (!Number.isSafeInteger(plan.contentLength) || plan.contentLength <= 0 || plan.contentLength > maxTrackBytes) throw ytmError("not-playable", "YouTube Music offered no usable audio for this track");
					if (failed) replans.push(now());
					const entry = {
						plan,
						plannedAt: now(),
						track: null
					};
					ready.set(id, entry, plan.contentLength);
					return entry;
				})();
				pending.set(id, job);
				const settled = () => {
					if (pending.get(id) === job) pending.delete(id);
				};
				job.then(settled, () => {
					record.failedAt = now();
					settled();
				});
			}
			return job;
		};
		const download = (videoId, entry) => {
			const track = new TrackBuffer(entry.plan.contentLength, entry.plan.mimeType);
			entry.track = track;
			const startedAt = now();
			let stalled = false;
			(async () => {
				const source = await entry.plan.open();
				if (entry.released) {
					source.abort();
					throw new Error("Track was released");
				}
				entry.stop = () => source.abort();
				const reader = source.stream.getReader();
				let quiet;
				try {
					for (;;) {
						quiet = setTimeout(() => {
							stalled = true;
							source.abort();
						}, stallMs);
						const { done, value } = await reader.read();
						clearTimeout(quiet);
						if (done) break;
						try {
							track.push(value);
						} catch (error) {
							source.abort();
							throw error;
						}
					}
				} finally {
					clearTimeout(quiet);
				}
				if (track.filled !== track.total) throw new Error("Track ended before its declared length");
			})().then(() => {
				log(`[Ytm] Download of ${videoId} by the ${entry.plan.route} route is complete: ${track.total} bytes in ${now() - startedAt}ms`);
			}, (error) => {
				track.fail(error);
				if (entry.released) return;
				const why = stalled ? `no data for ${stallMs}ms` : describeError(error);
				warn(`[Ytm] Download of ${videoId} by the ${entry.plan.route} route broke at ${track.filled} of ${track.total} bytes after ${now() - startedAt}ms: ${why}`);
			}).finally(() => {
				entry.stop = null;
			});
			return track;
		};
		const gone = () => new Response(null, {
			status: 503,
			headers: { "Access-Control-Allow-Origin": "*" }
		});
		const audio = {
			async issue(videoId, level = "high") {
				if (typeof videoId !== "string" || !VIDEO_ID.test(videoId)) throw ytmError("unsupported", "Invalid YouTube Music track id");
				if (!YTM_AUDIO_LEVELS.includes(level)) throw ytmError("unsupported", "Invalid YouTube Music quality level");
				const planned = (at) => prepare(videoId, at).catch((error) => {
					if (error !== sessionChanged) throw error;
					return prepare(videoId, at);
				});
				let served = level;
				const atHigh = async (lacks) => {
					served = "high";
					log(`[Ytm] ${videoId} is served at high in place of ultra`);
					const entry = await planned(served);
					if (lacks) withoutUltra.add(entry);
					return entry;
				};
				const lower = level === "ultra" ? ready.get(`${videoId}/high`) : void 0;
				const { plan } = await (usable(lower) && withoutUltra.has(lower) ? atHigh(true) : planned(level).catch((error) => {
					if (level !== "ultra") throw error;
					return atHigh(error instanceof NoUltraFormat);
				}));
				const key = randomKey();
				keys.set(key, {
					videoId,
					level: served,
					route: plan.route,
					contentLength: plan.contentLength,
					mimeType: plan.mimeType
				});
				while (keys.size > MAX_ISSUED_KEYS) keys.delete(keys.keys().next().value);
				return {
					url: urlOf(videoId, served, key),
					route: plan.route,
					itag: plan.itag,
					bitrate: plan.bitrate,
					...Number.isFinite(plan.loudnessDb) ? { loudnessDb: plan.loudnessDb } : {},
					...served === level ? {} : { level: served }
				};
			},
			async handle(request) {
				let url;
				try {
					url = new URL(request.url);
				} catch {
					return Response.error();
				}
				if (url.hostname !== "audio") return Response.error();
				const [videoId, level] = url.pathname.slice(1).split("/");
				return audio.serve({
					videoId,
					level,
					key: url.searchParams.get("k") ?? "",
					method: request.method,
					range: request.headers.get("range")
				});
			},
			async serve({ videoId, level, key, method = "GET", range: rangeHeader = null }) {
				try {
					const link = keys.get(key ?? "");
					if (method !== "GET" || typeof videoId !== "string" || !VIDEO_ID.test(videoId)) return Response.error();
					if (link?.videoId !== videoId || link.level !== level) return gone();
					const entry = await prepare(videoId, level, true);
					if (entry.plan.contentLength !== link.contentLength || entry.plan.mimeType !== link.mimeType) return gone();
					const track = entry.track ?? download(videoId, entry);
					const range = parseRangeHeader(rangeHeader, track.total);
					if (range?.invalid) return new Response(null, {
						status: 416,
						headers: {
							"Content-Range": `bytes */${track.total}`,
							"Access-Control-Allow-Origin": "*"
						}
					});
					const start = range ? range.start : 0;
					const end = range ? range.end : track.total - 1;
					const headers = {
						"Content-Type": track.mimeType,
						"Accept-Ranges": "bytes",
						"Access-Control-Allow-Origin": "*",
						"Content-Length": String(end - start + 1)
					};
					if (range) headers["Content-Range"] = `bytes ${start}-${end}/${track.total}`;
					return new Response(track.read(start, end), {
						status: range ? 206 : 200,
						headers
					});
				} catch (error) {
					return toErrorResult(error).error.code === "network" ? Response.error() : gone();
				}
			},
			clear(route) {
				generation.set(route, (generation.get(route) ?? 0) + 1);
				for (const [key, link] of keys) {
					if (link.route !== route) continue;
					const buffered = ready.get(`${link.videoId}/${link.level}`);
					if (!buffered || buffered.plan.route === route) keys.delete(key);
				}
				for (const id of ready.keys()) {
					if (ready.get(id).plan.route !== route) continue;
					ready.delete(id);
					history.delete(id);
				}
				withoutUltra = /* @__PURE__ */ new WeakSet();
			}
		};
		return audio;
	}
	module.exports = {
		NoUltraFormat,
		YTM_AUDIO_LEVELS,
		YTM_AUDIO_PRIVILEGED_SCHEME,
		YTM_AUDIO_SCHEME,
		createYtmAudio
	};
}));
//#endregion
//#region \0folia-vendor:bgutils-js/botguard
var require_botguard = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	module.exports = {
		__esModule: true,
		...require("./vendor.4d280a5523fc51ee.mjs")["v_62677574696c732d6a732f626f746775617264"]
	};
}));
//#endregion
//#region \0folia-vendor:bgutils-js/utils
var require_utils$1 = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	module.exports = {
		__esModule: true,
		...require("./vendor.4d280a5523fc51ee.mjs")["v_62677574696c732d6a732f7574696c73"]
	};
}));
//#endregion
//#region sources/ytm/main/poToken.cjs
var require_poToken = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const REQUEST_KEY = "O43z0dpjhgX20SCx4KAo";
	const SIGNALS = "__foliaYtmSignals";
	const MINT = "__foliaYtmMint";
	const DEFAULT_LIFETIME_MS = 216e5;
	const REQUEST_LIMIT_MS = 15e3;
	const loadBotGuardLibrary = async () => {
		const [botguard, utils] = await Promise.all([Promise.resolve().then(() => /* @__PURE__ */ __toESM(require_botguard(), 1)), Promise.resolve().then(() => /* @__PURE__ */ __toESM(require_utils$1(), 1))]);
		return {
			getChallenge: botguard.getChallenge,
			buildURL: utils.buildURL,
			getHeaders: utils.getHeaders
		};
	};
	const runProgram = (challenge) => `(async () => {
  const vm = globalThis[${JSON.stringify(challenge.globalName)}];
  if (!vm || typeof vm.a !== 'function') throw new Error('BotGuard is unavailable');
  let started;
  const functions = new Promise(resolve => { started = resolve; });
  const quiet = () => {};
  await vm.a(${JSON.stringify(challenge.program)}, snapshot => started(snapshot), true, undefined, quiet, [[], []], undefined, false, [quiet, quiet, quiet, quiet, quiet]);
  const snapshot = await functions;
  const signals = [];
  const answer = await new Promise(resolve => snapshot(resolve, [undefined, undefined, signals, undefined]));
  globalThis.${SIGNALS} = signals;
  return answer;
})()`;
	const installMinter = (integrityToken) => `(async () => {
  const standard = ${JSON.stringify(integrityToken)}.split('-').join('+').split('_').join('/').split('.').join('=');
  const mint = await globalThis.${SIGNALS}[0](Uint8Array.from(atob(standard), char => char.charCodeAt(0)));
  if (typeof mint !== 'function') throw new Error('BotGuard returned no minter');
  globalThis.${MINT} = async binding => {
    const bytes = await mint(new TextEncoder().encode(binding));
    return btoa(String.fromCharCode(...bytes)).split('+').join('-').split('/').join('_');
  };
  return true;
})()`;
	const mintIn = (binding) => `(typeof globalThis.${MINT} === 'function' ? globalThis.${MINT}(${JSON.stringify(binding)}) : null)`;
	function createYtmTokenMinter({ fetch, evaluate, loadLibrary = loadBotGuardLibrary, now = Date.now }) {
		let current = null;
		const ask = (input, init) => fetch(input, {
			...init,
			signal: AbortSignal.timeout(REQUEST_LIMIT_MS)
		});
		const setUp = async () => {
			const { getChallenge, buildURL, getHeaders } = await loadLibrary();
			const challenge = await getChallenge({
				fetchFunction: ask,
				requestKey: REQUEST_KEY,
				useYouTubeAPI: true
			});
			const interpreter = challenge?.interpreterJavascript?.privateDoNotAccessOrElseSafeScriptWrappedValue;
			if (!interpreter || !challenge.program || !challenge.globalName) throw new Error("BotGuard challenge is incomplete");
			await evaluate(`(() => { ${interpreter}\n })(); true`);
			const answer = await evaluate(runProgram(challenge));
			const response = await ask(buildURL("GenerateIT", true), {
				method: "POST",
				headers: getHeaders(),
				body: JSON.stringify([REQUEST_KEY, answer])
			});
			if (!response.ok) throw new Error(`BotGuard answer was refused (status ${response.status})`);
			const [integrityToken, lifetimeSeconds] = await response.json();
			if (typeof integrityToken !== "string" || !integrityToken) throw new Error("BotGuard returned no integrity token");
			await evaluate(installMinter(integrityToken));
			return Number(lifetimeSeconds) > 0 ? Number(lifetimeSeconds) * 1e3 : DEFAULT_LIFETIME_MS;
		};
		const minter = () => {
			if (!current || current.until !== null && now() >= current.until) {
				const holder = {
					ready: null,
					until: null
				};
				holder.ready = setUp().then((lifetimeMs) => {
					holder.until = now() + lifetimeMs / 2;
				});
				holder.ready.catch(() => {
					if (current === holder) current = null;
				});
				current = holder;
			}
			return current;
		};
		return { async mint(binding) {
			let holder = minter();
			await holder.ready;
			let token = await evaluate(mintIn(binding));
			if (typeof token !== "string") {
				if (current === holder) current = null;
				holder = minter();
				await holder.ready;
				token = await evaluate(mintIn(binding));
			}
			if (typeof token !== "string" || !token) throw new Error("BotGuard minted no token");
			return token;
		} };
	}
	module.exports = { createYtmTokenMinter };
}));
//#endregion
//#region sources/ytm/main/songVersion.cjs
var require_songVersion = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const OFFICIAL_VIDEO = "MUSIC_VIDEO_TYPE_OMV";
	const UPLOADED_VIDEO = "MUSIC_VIDEO_TYPE_UGC";
	const SONG = "MUSIC_VIDEO_TYPE_ATV";
	const kindOf = (watchEndpoint) => watchEndpoint?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType;
	const videoFieldsOf = (watchEndpoint) => {
		const kind = kindOf(watchEndpoint);
		if (kind === OFFICIAL_VIDEO) return {
			video: true,
			officialVideo: true
		};
		return kind === UPLOADED_VIDEO ? { video: true } : {};
	};
	function songEntryOf(wrappers, videoId) {
		return (wrappers.find((item) => item?.primary?.video_id === videoId)?.counterpart ?? []).find((entry) => kindOf(entry?.endpoint?.payload) === SONG) ?? null;
	}
	module.exports = {
		songEntryOf,
		videoFieldsOf
	};
}));
//#endregion
//#region sources/ytm/main/catalog.cjs
var require_catalog = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const { VIDEO_ID } = require_tiles();
	const { videoFieldsOf } = require_songVersion();
	const str = (value) => value == null ? "" : String(value);
	const squareArt = (url) => url.replace(/=w(\d+)-h(\d+)(-[^=/]*)?$/, (match, width, height, rest = "") => width === height && Number(width) < 544 ? `=w544-h544${rest}` : match);
	const thumbnailUrl = (thumbnails, maxWidth = 1200) => {
		const byWidth = (Array.isArray(thumbnails) ? thumbnails : []).filter((item) => typeof item?.url === "string").sort((left, right) => (left.width || 0) - (right.width || 0));
		const fitting = byWidth.filter((item) => (item.width || 0) <= maxWidth);
		return squareArt((fitting.at(-1) ?? byWidth[0])?.url ?? "");
	};
	const artistsOf = (list) => (Array.isArray(list) ? list : []).filter((artist) => str(artist?.name).trim()).map((artist) => ({
		id: str(artist.channel_id),
		name: str(artist.name).trim()
	}));
	const yearToTime = (value) => {
		const year = Number(/\b(19|20)\d{2}\b/.exec(str(value))?.[0]);
		return Number.isFinite(year) && year > 0 ? Date.UTC(year, 0, 1) : void 0;
	};
	function songFromListItem(item, context = {}) {
		const id = item?.id;
		if (typeof id !== "string" || !VIDEO_ID.test(id)) return null;
		const name = str(item.title);
		if (!name) return null;
		const artists = artistsOf(item.artists?.length ? item.artists : item.authors);
		return {
			id,
			name,
			artists: artists.length > 0 ? artists : context.artists ?? [],
			album: {
				id: str(item.album?.id) || context.albumId || "",
				name: str(item.album?.name) || context.albumName || "",
				coverUrl: thumbnailUrl(item.thumbnail?.contents ?? item.thumbnails) || context.coverUrl || ""
			},
			durationMs: Math.max(0, Number(item.duration?.seconds) || 0) * 1e3,
			...videoFieldsOf(item.flex_columns?.[0]?.title?.runs?.[0]?.endpoint?.payload)
		};
	}
	function songFromQueueItem(item) {
		const id = item?.video_id;
		if (typeof id !== "string" || !VIDEO_ID.test(id)) return null;
		return {
			id,
			name: str(item.title),
			artists: artistsOf(item.artists),
			album: {
				id: str(item.album?.id),
				name: str(item.album?.name),
				coverUrl: thumbnailUrl(item.thumbnail)
			},
			durationMs: Math.max(0, Number(item.duration?.seconds) || 0) * 1e3,
			...videoFieldsOf(item.endpoint?.payload)
		};
	}
	function albumFromCard(item, artists = []) {
		const id = item?.id;
		if (typeof id !== "string" || !id.startsWith("MPRE")) return null;
		const publishedAt = yearToTime(item.year ?? item.subtitle);
		return {
			id,
			type: "album",
			name: str(item.title),
			coverUrl: thumbnailUrl(item.thumbnail),
			artists: artistsOf(item.artists).length > 0 ? artistsOf(item.artists) : artists,
			...publishedAt === void 0 ? {} : { publishedAt }
		};
	}
	function albumFromSearchItem(item) {
		return albumFromCard({
			...item,
			thumbnail: item?.thumbnail?.contents ?? item?.thumbnails,
			artists: item?.artists ?? (item?.author ? [item.author] : [])
		});
	}
	function playlistFromSearchItem(item) {
		const browseId = str(item?.id);
		const id = browseId.startsWith("VL") ? browseId.slice(2) : "";
		if (!id) return null;
		const maker = artistsOf(item.author ? [item.author] : []);
		return {
			id,
			type: "playlist",
			name: str(item.title),
			coverUrl: thumbnailUrl(item.thumbnail?.contents ?? item.thumbnails),
			...maker.length > 0 ? { artists: maker } : {}
		};
	}
	const listIdOf = (url) => {
		try {
			return new URL(str(url)).searchParams.get("list") ?? "";
		} catch {
			return "";
		}
	};
	function albumFromPage(album, id) {
		const header = album?.header ?? {};
		const playlistId = listIdOf(album?.url);
		const name = str(header.title);
		const coverUrl = thumbnailUrl(header.thumbnail?.contents);
		const linked = (Array.isArray(header.strapline_text_one?.runs) ? header.strapline_text_one.runs : []).filter((run) => str(run?.endpoint?.payload?.browseId).startsWith("UC")).map((run) => ({
			id: run.endpoint.payload.browseId,
			name: str(run.text).trim()
		}));
		const artistText = str(header.strapline_text_one).trim();
		const artists = linked.length > 0 ? linked : artistText ? [{
			id: "",
			name: artistText
		}] : [];
		const items = (Array.isArray(album?.contents) ? album.contents : []).map((item) => songFromListItem(item, {
			artists,
			albumId: id,
			albumName: name,
			coverUrl
		})).filter(Boolean);
		const publishedAt = yearToTime(header.subtitle);
		return {
			collection: {
				id,
				type: "album",
				name,
				coverUrl,
				artists,
				trackCount: items.length,
				description: str(header.description?.description),
				...playlistId ? { playlistId } : {},
				...publishedAt === void 0 ? {} : { publishedAt }
			},
			items
		};
	}
	function artistFromPage(artist, id) {
		const header = artist?.header ?? {};
		const name = str(header.title);
		const self = [{
			id,
			name
		}];
		const sections = Array.isArray(artist?.sections) ? artist.sections : [];
		const shelf = sections.find((section) => section?.type === "MusicShelf");
		const albumShelves = sections.filter((section) => section?.type === "MusicCarouselShelf" && section.contents?.[0]?.item_type === "album").map((section) => ({
			items: section.contents.map((item) => albumFromCard(item, self)).filter(Boolean),
			more: str(section.header?.more_content?.endpoint?.payload?.browseId).startsWith("MPAD") ? section.header.more_content.endpoint : null
		}));
		return {
			collection: {
				id,
				type: "artist",
				name,
				coverUrl: thumbnailUrl(header.thumbnail?.contents ?? header.foreground_thumbnail?.contents),
				description: str(header.description)
			},
			songs: (Array.isArray(shelf?.contents) ? shelf.contents : []).map((item) => songFromListItem(item, { artists: self })).filter(Boolean),
			albumShelves
		};
	}
	function lyricsBrowseId(watchPage) {
		const tabs = watchPage?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs ?? [];
		for (const tab of tabs) {
			const endpoint = tab?.tabRenderer?.endpoint?.browseEndpoint;
			if (endpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType === "MUSIC_PAGE_TYPE_TRACK_LYRICS" && typeof endpoint.browseId === "string") return endpoint.browseId;
		}
		return null;
	}
	const lrcTime = (ms) => {
		const minutes = Math.floor(ms / 6e4);
		const seconds = (ms % 6e4 / 1e3).toFixed(3).padStart(6, "0");
		return `[${String(minutes).padStart(2, "0")}:${seconds}]`;
	};
	function lrcFromLyricsPage(page) {
		const timed = page?.contents?.elementRenderer?.newElement?.type?.componentType?.model?.timedLyricsModel?.lyricsData?.timedLyricsData;
		if (!Array.isArray(timed)) return null;
		const lines = [];
		for (const entry of timed) {
			const text = typeof entry?.lyricLine === "string" ? entry.lyricLine.replace(/\s+/g, " ").trim() : "";
			const startMs = Number(entry?.cueRange?.startTimeMilliseconds);
			if (/[\p{L}\p{N}]/u.test(text) && Number.isFinite(startMs) && startMs >= 0) lines.push(`${lrcTime(startMs)}${text}`);
		}
		return lines.length > 0 ? lines.join("\n") : null;
	}
	module.exports = {
		albumFromCard,
		albumFromPage,
		albumFromSearchItem,
		playlistFromSearchItem,
		artistFromPage,
		lrcFromLyricsPage,
		lyricsBrowseId,
		songFromListItem,
		songFromQueueItem,
		thumbnailUrl
	};
}));
//#endregion
//#region sources/ytm/main/webSignIn.cjs
var require_webSignIn = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const fs = require("node:fs");
	const { BrowserSignInError, cookieHeaderOf, isSignedIn } = require_browserSignIn();
	const { SIGN_IN_REASONS, describeError, toErrorResult, ytmError } = require_errors();
	const { isUser } = require_session();
	const WEB_SESSION_KEY = "YTM_WEB_SESSION_V1";
	const SIGN_IN_LIMIT_MS = 6e5;
	const ACCOUNT_LIMIT_MS = 45e3;
	const SWEEP_AGAIN_MS = 6e4;
	const FOLDER_IN_USE = "The folder of an earlier YouTube Music sign-in could not be removed; a browser may still be open on it";
	const ACCOUNT_ORIGINS = Object.freeze(["https://www.youtube.com", "https://music.youtube.com"]);
	const ACCOUNT_HEADERS = Object.freeze([
		"Cookie",
		"Authorization",
		"X-Goog-AuthUser",
		"X-Goog-PageId"
	]);
	const desktopChromeName = (version = process.versions.chrome, platform = process.platform) => {
		return `Mozilla/5.0 (${platform === "darwin" ? "Macintosh; Intel Mac OS X 10_15_7" : platform === "win32" ? "Windows NT 10.0; Win64; x64" : "X11; Linux x86_64"}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${String(version).split(".")[0]}.0.0.0 Safari/537.36`;
	};
	const guardAccountHeaders = (fetch) => (input, init = {}) => {
		const address = new URL(typeof input === "string" ? input : input.href ?? input.url);
		const headers = new Headers(init.headers ?? input.headers);
		if (ACCOUNT_ORIGINS.includes(address.origin)) return fetch(input, ACCOUNT_HEADERS.some((name) => headers.has(name)) ? {
			...init,
			redirect: "error"
		} : init);
		for (const name of ACCOUNT_HEADERS) headers.delete(name);
		return fetch(input, {
			...init,
			headers
		});
	};
	const isHeaderValue = (text) => /^[\x20-\x7e]*$/.test(text);
	const isWebSession = (value) => Boolean(value && value.version === 1 && typeof value.cookie === "string" && value.cookie && typeof value.userAgent === "string" && value.userAgent && isUser(value.user) && Number.isFinite(value.storedAt));
	function createYtmWebSessionRepository({ store, safeStorage, now = Date.now, log = (...args) => console.log(...args), warn = (...args) => console.warn(...args) }) {
		let loaded = false;
		let current = null;
		let unread = false;
		const canEncrypt = () => safeStorage?.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== "basic_text";
		let toldUnsealed = false;
		const persist = (replaced = null) => {
			if (!canEncrypt()) {
				store.delete(WEB_SESSION_KEY);
				if (!toldUnsealed) warn("[Ytm] Web sign-in is kept for this run only: OS encryption is unavailable");
				toldUnsealed = true;
				return;
			}
			try {
				store.set(WEB_SESSION_KEY, safeStorage.encryptString(JSON.stringify(current)).toString("base64"));
			} catch (error) {
				let removed = false;
				if (replaced && replaced.user.id !== current.user.id) try {
					store.delete(WEB_SESSION_KEY);
					removed = true;
				} catch {}
				warn(`[Ytm] Web sign-in could not be stored; ${removed ? "the one of another account stored before was removed" : "what is stored stays as it was"}`, error);
			}
		};
		return {
			get() {
				if (loaded) return current;
				loaded = true;
				try {
					const sealed = store.get(WEB_SESSION_KEY);
					if (typeof sealed !== "string") {
						log("[Ytm] No stored web sign-in");
						return null;
					}
					if (!canEncrypt()) {
						unread = true;
						warn("[Ytm] Stored web sign-in cannot be read: OS encryption is unavailable");
						return null;
					}
					const value = JSON.parse(safeStorage.decryptString(Buffer.from(sealed, "base64")));
					if (isWebSession(value)) current = value;
				} catch {}
				if (current) log(`[Ytm] Stored web sign-in restored, made ${Math.round((now() - current.storedAt) / 36e5)}h ago`);
				else warn("[Ytm] Stored web sign-in could not be restored");
				return current;
			},
			set({ cookie, userAgent, user }) {
				const value = {
					version: 1,
					cookie,
					userAgent,
					user: { ...user },
					storedAt: now()
				};
				if (!isWebSession(value)) throw new Error("Invalid YouTube Music web session");
				const replaced = canEncrypt() ? this.get() : null;
				loaded = true;
				current = value;
				persist(replaced);
			},
			setPremium(premium) {
				if (!this.get() || current.user.premium === premium) return;
				current.user.premium = premium;
				persist();
			},
			unreadable() {
				return !this.get() && unread;
			},
			clear() {
				loaded = true;
				current = null;
				unread = false;
				store.delete(WEB_SESSION_KEY);
			}
		};
	}
	function createYtmWebSignIn({ browser, profileDir, accountOf, keep, browserName = desktopChromeName, exists = (dir) => Boolean(fs.lstatSync(dir, { throwIfNoEntry: false })), now = Date.now, log = (...args) => console.log(...args), warn = (...args) => console.warn(...args), onLeaving = () => {} }) {
		let current = null;
		let lastSettled = Promise.resolve();
		let folderWork = Promise.resolve();
		let leaving = null;
		let mayBeLeft = true;
		let sweptAt = -Infinity;
		let sweeping = false;
		const clearFolder = (left = false) => {
			folderWork = folderWork.then(async () => {
				const dir = profileDir();
				if (!dir || !exists(dir)) return true;
				const ended = !left || await browser.endLeftBrowsers(dir);
				return await browser.removeProfile(dir) && ended;
			}).catch((error) => {
				warn(`[Ytm] The removal of the sign-in folder failed (${error?.code ?? "unknown"})`);
				return false;
			}).then((cleared) => {
				mayBeLeft = !cleared;
				return cleared;
			});
			return folderWork;
		};
		const sweep = () => lastSettled.then(() => clearFolder(true));
		const conclude = (login, state, words, say = log) => {
			clearTimeout(login.limit);
			login.state = state;
			say(`[Ytm] Web sign-in after ${now() - login.startedAt}ms: ${words}`);
		};
		const end = (login, words) => {
			if (login?.state !== "waiting") return;
			conclude(login, "expired", words);
			login.opened?.stop();
		};
		const runOut = (login) => {
			if (login.state !== "waiting") return;
			login.ranOut = true;
			log(`[Ytm] The time for the web sign-in is over after ${now() - login.startedAt}ms: its browser is ended, and its folder read`);
			login.opened.stop();
		};
		const askAccount = (signIn) => {
			let limit;
			return Promise.race([accountOf(signIn), new Promise((_, reject) => {
				limit = setTimeout(() => reject(ytmError("network", "YouTube Music did not answer", `no answer in ${ACCOUNT_LIMIT_MS}ms`, SIGN_IN_REASONS.NO_ANSWER)), ACCOUNT_LIMIT_MS);
			})]).finally(() => clearTimeout(limit));
		};
		const settle = async (login, browserPath, outcome, folderDone) => {
			let cookies = [];
			let failure;
			if (login.state === "waiting") {
				if (outcome !== "closed" && !(outcome === "stopped" && login.ranOut)) failure = new BrowserSignInError("exited");
				else cookies = await browser.readCookies(browserPath, profileDir()).catch((error) => {
					failure = error;
					return [];
				});
			}
			await clearFolder();
			folderDone();
			try {
				if (login.state !== "waiting") return;
				if (login.ranOut && (failure || !isSignedIn(cookies))) {
					conclude(login, "expired", `given up, the time for it is over${failure ? `; the browser's folder could not be read (${failure.code ?? "unknown"})` : ""}`);
					return;
				}
				if (failure) throw failure;
				if (!isSignedIn(cookies)) {
					conclude(login, "expired", "the browser was closed without a sign-in");
					return;
				}
				const signIn = {
					cookie: cookieHeaderOf(cookies),
					userAgent: browserName()
				};
				if (!isHeaderValue(signIn.cookie)) throw new BrowserSignInError("protocol");
				const user = await askAccount(signIn);
				if (login.state !== "waiting") return;
				keep({
					...signIn,
					user
				});
				login.user = user;
				conclude(login, "confirmed", "signed in");
			} catch (error) {
				if (login.state !== "waiting") return;
				login.failure = toErrorResult(error).error;
				conclude(login, "error", `failed, ${describeError(error)}`, warn);
			}
		};
		return {
			async start() {
				const dir = profileDir();
				const browserPath = dir ? await browser.findBrowser() : null;
				if (!browserPath) throw ytmError("unsupported", "No browser for the YouTube Music sign-in was found", void 0, SIGN_IN_REASONS.NO_BROWSER);
				end(current, "replaced by a new start");
				const login = {
					state: "waiting",
					startedAt: now()
				};
				current = login;
				const cleared = await sweep();
				if (login.state !== "waiting") throw ytmError("unavailable", "YouTube Music sign-in was cancelled or started again");
				if (!cleared) {
					const refusal = ytmError("unavailable", FOLDER_IN_USE, void 0, SIGN_IN_REASONS.FOLDER_IN_USE);
					login.failure = toErrorResult(refusal).error;
					conclude(login, "error", "not started, the folder of an earlier sign-in is still in use", warn);
					throw refusal;
				}
				login.opened = browser.openSignIn(browserPath, dir);
				login.limit = setTimeout(() => runOut(login), SIGN_IN_LIMIT_MS);
				login.limit.unref?.();
				let folderDone;
				const gone = new Promise((resolve) => {
					folderDone = resolve;
				}).then(() => {
					if (leaving === gone) leaving = null;
				});
				leaving = gone;
				onLeaving(gone);
				lastSettled = login.opened.closed.then((outcome) => settle(login, browserPath, outcome, folderDone));
				return {};
			},
			check() {
				if (!current) return { state: "expired" };
				const { state, user, failure } = current;
				return {
					state,
					...user ? { user } : {},
					...failure
				};
			},
			cancel(words = "cancelled") {
				end(current, words);
				current = null;
			},
			sweep,
			sweepIfLeft() {
				if (!mayBeLeft || sweeping || now() - sweptAt < SWEEP_AGAIN_MS) return;
				sweeping = true;
				sweptAt = now();
				const done = () => {
					sweeping = false;
				};
				sweep().then(done, done);
			},
			quit() {
				this.cancel("the app is quitting");
				return leaving;
			}
		};
	}
	module.exports = {
		createYtmWebSessionRepository,
		createYtmWebSignIn,
		desktopChromeName,
		guardAccountHeaders,
		WEB_SESSION_KEY
	};
}));
//#endregion
//#region sources/ytm/main/webPages.cjs
var require_webPages = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const { publicAccountId } = require_session();
	const { thumbnailUrl } = require_catalog();
	const textOf = (node) => {
		if (typeof node?.simpleText === "string") return node.simpleText;
		return Array.isArray(node?.runs) ? node.runs.map((run) => run?.text ?? "").join("") : "";
	};
	function signedInMarkOf(data) {
		const mark = ((data?.responseContext?.serviceTrackingParams ?? []).find((service) => service?.service === "GFEEDBACK")?.params ?? []).find((param) => param?.key === "logged_in")?.value;
		return typeof mark === "string" ? mark : void 0;
	}
	function accountFromList(data) {
		const accounts = [];
		for (const action of data?.actions ?? []) for (const section of action?.getMultiPageMenuAction?.menu?.multiPageMenuRenderer?.sections ?? []) for (const group of section?.accountSectionListRenderer?.contents ?? []) for (const entry of group?.accountItemSectionRenderer?.contents ?? []) if (entry?.accountItem) accounts.push(entry.accountItem);
		const account = accounts.find((item) => item.isSelected) ?? accounts[0];
		const nickname = textOf(account?.accountName);
		if (!nickname) return null;
		const gaiaId = (account.serviceEndpoint?.selectActiveIdentityEndpoint?.supportedTokens ?? []).map((token) => token?.accountStateToken?.obfuscatedGaiaId).find((value) => typeof value === "string" && value);
		const avatarUrl = account.accountPhoto?.thumbnails?.at(-1)?.url;
		return {
			id: publicAccountId(gaiaId ?? (textOf(account.channelHandle) || nickname)),
			nickname,
			avatarUrl: typeof avatarUrl === "string" ? avatarUrl : "",
			premium: false
		};
	}
	function premiumFromMenu(data) {
		const icons = /* @__PURE__ */ new Set();
		const visit = (value) => {
			if (!value || typeof value !== "object") return;
			if (typeof value.iconType === "string") icons.add(value.iconType);
			Object.values(value).forEach(visit);
		};
		visit(data);
		if (icons.has("UNLIMITED")) return false;
		return icons.has("MONETIZATION_ON") ? true : void 0;
	}
	function readGrid(data) {
		let grid;
		const visit = (value) => {
			if (grid || !value || typeof value !== "object") return;
			if (Array.isArray(value)) {
				value.forEach(visit);
				return;
			}
			for (const [key, child] of Object.entries(value)) if (key === "gridRenderer" || key === "gridContinuation") grid ??= child;
			else visit(child);
		};
		visit(data);
		const rows = (Array.isArray(grid?.items) ? grid.items : []).map((item) => item?.musicTwoRowItemRenderer).filter(Boolean);
		const continuation = grid?.continuations?.[0]?.nextContinuationData?.continuation;
		return {
			rows,
			...typeof continuation === "string" && continuation ? { continuation } : {}
		};
	}
	const countIn = (text) => {
		const count = [...String(text).matchAll(/(?<!\d[.,   ]?)(\d+(?:[.,   ]\d{3})*)\s*(?:首歌曲|首曲目|(?:songs?|videos?|tracks?|lagu)\b)/gi)].at(-1)?.[1];
		return count ? Number(count.replace(/[.,   ]/g, "")) : void 0;
	};
	const holds = (value, keys) => Boolean(value) && typeof value === "object" && Object.entries(value).some(([key, child]) => keys.includes(key) || holds(child, keys));
	function playlistOwnershipOf(data) {
		const editable = "musicEditablePlaylistDetailHeaderRenderer";
		const headers = [data?.header];
		const browse = data?.contents?.twoColumnBrowseResultsRenderer ?? data?.contents?.singleColumnBrowseResultsRenderer;
		for (const tab of browse?.tabs ?? []) headers.push(...tab?.tabRenderer?.content?.sectionListRenderer?.contents ?? []);
		if (headers.some((header) => Boolean(header?.[editable]))) return true;
		if (headers.some((header) => PLAYLIST_HEADERS.some((key) => Boolean(header?.[key])))) return false;
	}
	function collectionFromRow(row) {
		const browseId = row?.navigationEndpoint?.browseEndpoint?.browseId;
		const name = textOf(row?.title).trim();
		if (typeof browseId !== "string" || !name) return null;
		const coverUrl = thumbnailUrl(row.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails);
		const runs = Array.isArray(row.subtitle?.runs) ? row.subtitle.runs : [];
		const lastWords = String(runs.at(-1)?.text ?? "");
		if (browseId.startsWith("MPRE")) {
			const playlistId = row.thumbnailOverlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchPlaylistEndpoint?.playlistId;
			const artists = runs.map((run) => ({
				id: run?.navigationEndpoint?.browseEndpoint?.browseId,
				name: String(run?.text ?? "").trim()
			})).filter((artist) => typeof artist.id === "string" && artist.id.startsWith("UC") && artist.name);
			return {
				id: browseId,
				type: "album",
				name,
				coverUrl,
				...typeof playlistId === "string" && playlistId ? { playlistId } : {},
				artists,
				.../^(19|20)\d{2}$/.test(lastWords.trim()) ? { year: Number(lastWords) } : {}
			};
		}
		if (!browseId.startsWith("VL") || browseId.length < 4) return null;
		const id = browseId.slice(2);
		const count = countIn(lastWords);
		return {
			id,
			type: "playlist",
			name,
			coverUrl,
			...count !== void 0 ? { trackCount: count } : {},
			...id === "LM" ? { isLiked: true } : {},
			...holds(row.menu, ["playlistEditorEndpoint", "deletePlaylistEndpoint"]) ? { isOwned: true } : {}
		};
	}
	const ROW_ID = /^[\w-]{1,64}$/;
	const PLAYLIST_ROW_LISTS = [
		"musicPlaylistShelfRenderer",
		"musicPlaylistShelfContinuation",
		"appendContinuationItemsAction"
	];
	function playlistRowsOf(data) {
		const rows = [];
		const visit = (value, within) => {
			if (!value || typeof value !== "object") return;
			if (Array.isArray(value)) {
				value.forEach((item) => visit(item, within));
				return;
			}
			for (const [key, child] of Object.entries(value)) {
				const row = within && key === "musicResponsiveListItemRenderer" ? child?.playlistItemData : void 0;
				if (!row) {
					visit(child, within || PLAYLIST_ROW_LISTS.includes(key));
					continue;
				}
				const { videoId, playlistSetVideoId: setVideoId } = row;
				if (typeof videoId === "string") rows.push({
					videoId,
					setVideoId: typeof setVideoId === "string" && ROW_ID.test(setVideoId) ? setVideoId : ""
				});
			}
		};
		visit(data, false);
		return rows;
	}
	const PLAYLIST_HEADERS = ["musicResponsiveHeaderRenderer", "musicDetailHeaderRenderer"];
	function playlistCountOf(data) {
		let line;
		const visit = (value) => {
			if (line !== void 0 || !value || typeof value !== "object") return;
			for (const [key, child] of Object.entries(value)) if (PLAYLIST_HEADERS.includes(key) && child?.secondSubtitle) line ??= textOf(child.secondSubtitle);
			else visit(child);
		};
		visit(data);
		return line === void 0 ? void 0 : countIn(line);
	}
	module.exports = {
		accountFromList,
		collectionFromRow,
		playlistCountOf,
		playlistOwnershipOf,
		playlistRowsOf,
		premiumFromMenu,
		readGrid,
		ROW_ID,
		signedInMarkOf
	};
}));
//#endregion
//#region sources/ytm/main/webSaves.cjs
var require_webSaves = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const { likeIn, saveCommandOn, savedStateOn } = require_tiles();
	function saveButtonsOf(data) {
		const buttons = [];
		const visit = (value) => {
			if (!value || typeof value !== "object") return;
			if (Array.isArray(value)) {
				value.forEach(visit);
				return;
			}
			for (const [key, child] of Object.entries(value)) {
				if (key !== "musicResponsiveHeaderRenderer") {
					visit(child);
					continue;
				}
				for (const item of Array.isArray(child?.buttons) ? child.buttons : []) {
					const button = item?.toggleButtonRenderer;
					const list = likeIn(button?.defaultServiceEndpoint, "LIKE")?.target?.playlistId;
					if (typeof button?.isToggled === "boolean" && typeof list === "string" && list) buttons.push(button);
				}
			}
		};
		visit(data);
		return buttons;
	}
	const savedStateOf = (data) => savedStateOn(saveButtonsOf(data));
	const saveCommandOf = (data, saved) => saveCommandOn(saveButtonsOf(data), saved);
	module.exports = {
		saveCommandOf,
		savedStateOf
	};
}));
//#endregion
//#region sources/ytm/main/webExplore.cjs
var require_webExplore = __commonJSMin(((exports, module) => {
const { VIDEO_ID } = require_tiles();
const { thumbnailUrl } = require_catalog();
const { describeError, toErrorResult } = require_errors();
const { videoFieldsOf } = require_songVersion();

// electron/ytm/webExplore.cjs
// The explore page of the account of the web sign-in: YouTube Music's own pages as its web
// client is given them (raw browse JSON), read into the wire shapes of the `explore` operation's
// answer. The home feed comes first, a part a request; after its last part the explore page and
// the charts page, a page each. The layouts read here are those of the answers a guest was given
// on 2026-10-08; of an account's answers only the counts were at hand (the same layouts, and a
// shelf of podcast episodes, which is left out).

const HOME = 'FEmusic_home';
// The pages after the home feed, in this order. A page is asked for by its name here, which the
// page before it hands out as its `continuation`: no token of YouTube's is such a name.
const LATER_PAGES = ['FEmusic_explore', 'FEmusic_charts'];

const LIST_ID = /^[\w-]{2,128}$/;
const ARTIST_ID = /^UC[\w-]{10,62}$/;

const textOf = node => typeof node?.simpleText === 'string' ? node.simpleText.trim() : (Array.isArray(node?.runs) ? node.runs.map(run => run?.text ?? '').join('') : '').trim();

const pageTypeOf = endpoint => endpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType;

// The artists a line names with a link. One linked to an artist's page has that page's id; one
// linked to another channel (a video's uploader) is a name alone, with no id. A name the
// line gives without a link cannot be told from the words around it, and is left out.
const artistsOf = line => (Array.isArray(line?.runs) ? line.runs : [])
  .filter(run => ARTIST_ID.test(run?.navigationEndpoint?.browseEndpoint?.browseId ?? '') && run.text?.trim())
  .map(run => ({
    id: pageTypeOf(run.navigationEndpoint) === 'MUSIC_PAGE_TYPE_ARTIST' ? run.navigationEndpoint.browseEndpoint.browseId : '',
    name: run.text.trim(),
  }));

// What an entry stands for, told by where it leads: a video is a song to play; a list that
// plays instead of opening is a mix where its id begins with RD (a mix has no page of its own:
// it is the queue YouTube makes up for its id), else a playlist with a page; a page is an
// album, a playlist or an artist. Null for a page of any other kind (a podcast episode, a
// channel that is no artist's).
function entryLeadingTo(endpoint, { name, coverUrl, artists, albumLine }) {
  const videoId = endpoint.watchEndpoint?.videoId;
  if (videoId !== undefined) {
    if (typeof videoId !== 'string' || !VIDEO_ID.test(videoId)) return null;
    const album = (Array.isArray(albumLine?.runs) ? albumLine.runs : [])
      .find(run => pageTypeOf(run?.navigationEndpoint) === 'MUSIC_PAGE_TYPE_ALBUM')?.navigationEndpoint.browseEndpoint.browseId;
    // (No entry of these pages says how long its song is.)
    return {
      kind: 'song',
      song: {
        id: videoId, name, artists, album: { id: album ?? '', name: album ? many(albumLine?.runs).find(run => run?.navigationEndpoint?.browseEndpoint?.browseId === album)?.text ?? '' : '', coverUrl }, durationMs: 0,
        ...videoFieldsOf(endpoint.watchEndpoint),
      },
    };
  }
  const played = endpoint.watchPlaylistEndpoint?.playlistId;
  if (played !== undefined) {
    if (typeof played !== 'string' || !LIST_ID.test(played)) return null;
    return { kind: 'collection', collection: { id: played, type: 'playlist', name, coverUrl, ...(played.startsWith('RD') ? { mix: true } : {}) } };
  }
  const id = endpoint.browseEndpoint?.browseId;
  if (typeof id !== 'string') return null;
  switch (pageTypeOf(endpoint)) {
    case 'MUSIC_PAGE_TYPE_ALBUM':
      return id.startsWith('MPRE') && LIST_ID.test(id) ? { kind: 'collection', collection: { id, type: 'album', name, coverUrl, artists } } : null;
    case 'MUSIC_PAGE_TYPE_PLAYLIST': {
      // A playlist's page is named VL and the list's id. (LM is the liked-music list, and is marked as it.)
      const playlistId = id.slice(2);
      if (!id.startsWith('VL') || !LIST_ID.test(playlistId)) return null;
      return { kind: 'collection', collection: { id: playlistId, type: 'playlist', name, coverUrl, ...(playlistId.startsWith('RD') ? { mix: true } : {}), ...(playlistId === 'LM' ? { isLiked: true } : {}) } };
    }
    case 'MUSIC_PAGE_TYPE_ARTIST':
      return ARTIST_ID.test(id) ? { kind: 'collection', collection: { id, type: 'artist', name, coverUrl } } : null;
    default:
      return null;
  }
}

// One entry of a shelf as an item of the explore page, or null for what the page does not show
// (a podcast episode, a link to a mood or a genre, anything in a layout not known here). An
// entry comes in one of two layouts, a card of two rows or a row of a list, and a layout does
// not say the kind (the rows of the explore page are songs, those of the charts page artists).
function exploreItemFromEntry(entry) {
  const card = entry?.musicTwoRowItemRenderer;
  const row = entry?.musicResponsiveListItemRenderer;
  const columns = (Array.isArray(row?.flexColumns) ? row.flexColumns : []).map(column => column?.musicResponsiveListItemFlexColumnRenderer?.text);
  const title = card ? card.title : columns[0];
  const name = textOf(title);
  // The row of a song leads nowhere itself: its title does.
  const source = card ?? row;
  const play = (source?.thumbnailOverlay ?? source?.overlay)?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint;
  const direct = source?.navigationEndpoint ?? title?.runs?.[0]?.navigationEndpoint;
  let endpoint = direct ?? play;
  if (!name || !endpoint) return null;
  const browseId = endpoint.browseEndpoint?.browseId;
  if (typeof browseId === 'string' && !pageTypeOf(endpoint) && /^(MPRE|VL)/.test(browseId)) {
    const pageType = browseId.startsWith('MPRE') ? 'MUSIC_PAGE_TYPE_ALBUM' : 'MUSIC_PAGE_TYPE_PLAYLIST';
    endpoint = { browseEndpoint: { browseId, browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType } } } };
  }
  const watch = endpoint.watchEndpoint;
  const mixId = watch?.playlistId;
  if (typeof mixId === 'string' && LIST_ID.test(mixId) && mixId.startsWith('RD')
    && (!watch.videoId || (card && /^RD(?:TMAK|CLAK|MM)/.test(mixId) && !watch.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType))) {
    endpoint = { watchPlaylistEndpoint: { playlistId: mixId } };
  }
  const thumbnails = (card?.thumbnailRenderer ?? row?.thumbnail)?.musicThumbnailRenderer?.thumbnail?.thumbnails;
  const coverUrl = thumbnailUrl(thumbnails);
  const albumLine = columns.slice(1).find(line => many(line?.runs).some(run => pageTypeOf(run?.navigationEndpoint) === 'MUSIC_PAGE_TYPE_ALBUM'));
  const item = entryLeadingTo(endpoint, { name, coverUrl, artists: artistsOf(card ? card.subtitle : columns[1]), albumLine });
  if (item?.collection?.mix && typeof watch?.videoId === 'string' && VIDEO_ID.test(watch.videoId)) item.collection.videoId = watch.videoId;
  // A video shows a still of itself, 16:9 (800 × 450 on a card, 400 × 225 in a row), anything
  // else a square picture. An entry with a wide picture names it, for a layout to keep the
  // picture's proportions.
  const isWide = (Array.isArray(thumbnails) ? thumbnails : []).some(picture => picture?.width > picture?.height);
  return item && isWide ? { ...item, wideCoverUrl: coverUrl } : item;
}

// Home recommendations have their own walk. Do not reset Explore's deduplication set or
// consume its next-page cursor. Only follow continuations of the signed-in Music home tab.
const SUPER_MIX = 'RDTMAK5uy_kset8DisdE7LSD4TNjEVvrKRTmG7a56sY';
const many = value => Array.isArray(value) ? value : [];
function homeSections(data) {
  const contents = data?.contents;
  const browse = contents?.singleColumnBrowseResultsRenderer ?? contents?.twoColumnBrowseResultsRenderer;
  const tabs = many(browse?.tabs).map(t => t?.tabRenderer).filter(t => t?.content?.sectionListRenderer);
  const list = data?.continuationContents?.sectionListContinuation
    ?? (tabs.find(t => t.selected) ?? tabs[0])?.content?.sectionListRenderer ?? contents?.sectionListRenderer;
  const appended = [...many(data?.onResponseReceivedActions), ...many(data?.onResponseReceivedEndpoints)]
    .flatMap(action => many(action?.appendContinuationItemsAction?.continuationItems));
  const rows = [...many(list?.contents), ...appended];
  const panels = rows.flatMap(row => row?.itemSectionRenderer ? many(row.itemSectionRenderer.contents) : [row]);
  const sections = [];
  for (const panel of panels) {
    const shelf = panel?.musicCarouselShelfRenderer ?? panel?.musicShelfRenderer ?? panel?.gridRenderer;
    if (!shelf) continue;
    const heading = shelf.header?.musicCarouselShelfBasicHeaderRenderer ?? shelf.header?.gridHeaderRenderer ?? shelf;
    const title = textOf(heading.title);
    const items = many(shelf.contents ?? shelf.items).map(exploreItemFromEntry).filter(Boolean);
    if (items.length) sections.push({ title, items });
  }
  const next = many(list?.continuations).map(c => c?.nextContinuationData?.continuation ?? c?.reloadContinuationData?.continuation).find(Boolean)
    ?? rows.map(r => r?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token).find(Boolean);
  return { sections, ...(typeof next === 'string' && next && next.length <= 8192 ? { continuation: next } : {}) };
}

// Resolve the public Supermix list identifier through the user's own session. Never fabricate
// a playable card when Music doesn't return a title and a non-empty track list.
function superMixCard(data) {
  const b = data?.contents?.twoColumnBrowseResultsRenderer ?? data?.contents?.singleColumnBrowseResultsRenderer;
  const panels = [...many(b?.tabs).flatMap(t => many(t?.tabRenderer?.content?.sectionListRenderer?.contents)),
    ...many(b?.secondaryContents?.sectionListRenderer?.contents)];
  const header = [data?.header, ...panels].map(p => p?.musicResponsiveHeaderRenderer ?? p?.musicDetailHeaderRenderer).find(Boolean);
  const entries = panels.flatMap(p => many(p?.musicPlaylistShelfRenderer?.contents));
  const name = textOf(header?.title);
  const song = entries.map(e => e?.musicResponsiveListItemRenderer).find(r => r?.playlistItemData?.videoId);
  if (!name || !song) return null;
  const coverUrl = thumbnailUrl(header?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails)
    || thumbnailUrl(song.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails);
  return { id: SUPER_MIX, name, type: 'playlist', mix: true, coverUrl, description: 'YouTube Music' };
}

async function homeRecommendations(browse, log, now, isSignedOut) {
  const lists = new Map(), fromSongs = new Map(), visited = new Set();
  let cursor, pages = 0;
  const started = now();
  const groups = [];
  for (let i = 0; i < 7; i++) {
    let page;
    try {
      page = homeSections(await browse(cursor ? { continuation: cursor } : { browseId: HOME }));
    } catch (error) {
      if (!i || isSignedOut(error) || toErrorResult(error).error.code === 'auth-required' || !lists.size) throw error;
      log('[Ytm] A further home page was unavailable. Retaining earlier collections.');
      break;
    }
    pages++;
    for (const shelf of page.sections) {
      const group = [];
      for (const entry of shelf.items) {
        if (entry.kind === 'song') {
          const { album, artists } = entry.song;
          if (album.id.startsWith('MPRE') && LIST_ID.test(album.id) && album.name && !fromSongs.has(album.id)) {
            fromSongs.set(album.id, { ...album, artists, type: 'album', description: shelf.title, fromSong: true });
          }
          continue;
        }
        const item = entry.collection;
        if (item.type === 'artist' || item.id === 'LM' || lists.has(item.id)) continue;
        const card = { ...item, description: shelf.title || 'YouTube Music' };
        lists.set(item.id, card);
        group.push(card);
      }
      if (group.length) groups.push(group);
    }
    cursor = page.continuation;
    if (!cursor || visited.has(cursor) || now() - started >= 8500) break;
    visited.add(cursor);
    if (pages >= 4 && lists.size >= 65 && [...lists.values()].filter(x => x.type === 'album').length >= 10 && lists.has(SUPER_MIX)) break;
  }
  let first = lists.get(SUPER_MIX) ?? [...lists.values()].find(x => x.mix && /super\s*mix|超级合辑|超級合輯/i.test(x.name));
  if (!first && now() - started < 10000) {
    try {
      first = superMixCard(await browse({ browseId: 'VL' + SUPER_MIX }));
    } catch (error) {
      if (isSignedOut(error) || toErrorResult(error).error.code === 'auth-required') throw error;
      log('[Ytm] The account did not return a Supermix page.');
    }
  }
  const items = first ? [first] : [];
  // Surface something from each native heading before a single long shelf fills all 35 places.
  for (let i = 0; groups.some(g => g.length > i); i++) {
    for (const group of groups) if (group[i] && group[i].id !== first?.id) items.push(group[i]);
  }
  const albums = items.filter(x => x.type === 'album').length;
  if (!albums) items.splice(Math.min(items.length, 4), 0, ...[...fromSongs.values()].slice(0, 8));
  log('[Ytm] Home: ' + pages + ' page(s), ' + groups.length + ' shelves, ' + albums + ' album cards, ' +
    items.filter(x => x.mix).length + ' mixes, Supermix: ' + Boolean(first));
  return { items };
}

const readWebShelves = homeSections;

// A shelf by its heading and its entries, in whatever order they come.
const shelfKey = section => JSON.stringify([
  section.title,
  ...section.items.map(item => (item.kind === 'song' ? `song:${item.song.id}` : `${item.collection.type}:${item.collection.id}`)).sort(),
]);

// `browse` makes one signed-in /browse request as the web client and answers YouTube's raw JSON.
function createWebExplore({ browse, log = (...args) => console.log(...args), warn = (...args) => console.warn(...args) }) {
  // The shelves answered since the page was last asked for from its start.
  let answered = new Set();

  // One page of the explore page's shelves, in the shape of the `explore` operation's answer.
  // Without `continuation` the page is asked for from its start (the first part of the home
  // feed); with the `continuation` of an answer, the page after that answer's. The home feed
  // names its own further part; after its last part, and after each page of LATER_PAGES, the
  // next page is named here. The answer of the last page has no `continuation`.
  async function page(continuation) {
    if (!continuation) answered = new Set();
    // (An answer that arrives after the page was asked for from its start again is of the read before.)
    const own = answered;
    const later = LATER_PAGES.indexOf(continuation);
    const isFurtherPart = Boolean(continuation) && later < 0;
    const browseId = later >= 0 ? continuation : HOME;
    const read = readWebShelves(await browse(isFurtherPart ? { continuation } : { browseId }).catch(error => {
      // One of the pages after the feed that YouTube will not give (only the feed was read with an
      // account, 2026-10-08) is passed over: asked for again under the same name it would be
      // refused again, and the pages after it would never be reached. A sign-in that is no longer
      // taken and a network that fails are not such an answer.
      const { code } = toErrorResult(error).error;
      if (later < 0 || code === 'auth-required' || code === 'network') throw error;
      warn(`[Ytm] Explore page as the web client (${browseId}) could not be read: ${describeError(error)}; it is passed over`);
      return {};
    }));
    // The home feed names a heading of an earlier part again (measured 2026-10-08 with an account:
    // one of the three headings of its second part; whether with the same entries was not
    // measured), and the later pages can hold a shelf of the feed. A shelf with the heading and
    // the entries of one answered before is not answered again.
    const sections = read.sections.filter(section => {
      const key = shelfKey(section);
      if (own.has(key)) return false;
      own.add(key);
      return true;
    });
    const next = later >= 0 ? LATER_PAGES[later + 1] : read.continuation ?? LATER_PAGES[0];
    log(`[Ytm] Explore page as the web client (${browseId}${isFurtherPart ? ', a further part' : ''}): ${sections.length} shelves, ${sections.reduce((sum, section) => sum + section.items.length, 0)} entries; ${read.sections.length - sections.length} shelves met before left out; ${next ? 'a page follows' : 'the last page'}`);
    return { sections, ...(next ? { continuation: next } : {}) };
  }

  return { page };
}

module.exports = { homeRecommendations, createWebExplore, exploreItemFromEntry, readWebShelves };
}));
//#endregion
//#region \0folia-vendor:youtubei.js
var require__folia_vendor_youtubei = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	module.exports = {
		__esModule: true,
		...require("./vendor.4d280a5523fc51ee.mjs")["v_796f7574756265692e6a73"]
	};
}));
//#endregion
//#region \0folia-vendor:googlevideo/sabr-stream
var require_sabr_stream = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	module.exports = {
		__esModule: true,
		...require("./vendor.4d280a5523fc51ee.mjs")["v_676f6f676c65766964656f2f736162722d73747265616d"]
	};
}));
//#endregion
//#region \0folia-vendor:googlevideo/utils
var require_utils = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	module.exports = {
		__esModule: true,
		...require("./vendor.4d280a5523fc51ee.mjs")["v_676f6f676c65766964656f2f7574696c73"]
	};
}));
//#endregion
//#region sources/ytm/main/ytmApiBridge.cjs
var require_ytmApiBridge = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const crypto = require("node:crypto");
	const { AsyncLocalStorage } = require("node:async_hooks");
	const { takeDeviceSignIn } = require_session();
	const { NoUltraFormat, YTM_AUDIO_LEVELS, createYtmAudio } = require_audio();
	const { createYtmTokenMinter } = require_poToken();
	const tiles = require_tiles();
	const catalog = require_catalog();
	const { SIGN_IN_REASONS, YtmError, describeError, toErrorResult, ytmError } = require_errors();
	const { createBrowserSignIn } = require_browserSignIn();
	const { createYtmWebSessionRepository, createYtmWebSignIn, desktopChromeName, guardAccountHeaders } = require_webSignIn();
	const webPages = require_webPages();
	const webSaves = require_webSaves();
	const { createWebExplore, homeRecommendations } = require_webExplore();
	const songVersion = require_songVersion();
	const YTM_OPERATIONS = Object.freeze([
		"login_status",
		"logout",
		"web_login_start",
		"web_login_check",
		"web_login_open",
		"web_login_cancel",
		"search_songs",
		"search_albums",
		"search_playlists",
		"song_detail",
		"song_detail_en",
		"song_detail_zh",
		"lyrics",
		"album",
		"artist",
		"playlist",
		"public_playlist",
		"user_playlists",
		"user_albums",
		"audio",
		"explore",
		"mix",
		"playlist_edit",
		"list_save",
		"list_saved",
		"song_like",
		"song_versions",
		"played_as"
	]);
	const REVOKE_URL = "https://www.youtube.com/o/oauth2/revoke";
	const ACCOUNT_ROUTE = "member";
	const MOBILE_BROWSE_URL = "https://music.youtube.com/youtubei/v1/browse?prettyPrint=false";
	const WATCH_URL = "https://music.youtube.com/youtubei/v1/next?prettyPrint=false";
	const MOBILE_CLIENT = Object.freeze({
		clientName: "ANDROID_MUSIC",
		clientVersion: "7.21.50"
	});
	const PAGE_LANGUAGES = Object.freeze({
		"zh-CN": "zh-CN",
		en: "en",
		in: "id"
	});
	const PLAYLISTS_TAB = "FEmusic_liked_playlists";
	const ALBUMS_TAB = "FEmusic_liked_albums";
	const MAX_EDITED_SONGS = 100;
	const ACCOUNT_LISTS = Object.freeze([
		"LM",
		"LL",
		"WL"
	]);
	const PLAYLIST_OWNERSHIP_REQUESTS = 4;
	const PLAYLIST_OWNERSHIP_TTL_MS = 3e5;
	const PLAYLIST_OWNERSHIP_WAIT_MS = 2500;
	const SAVE_CHECK_MS = 500;
	const SAVE_CHECKS = 20;
	const SESSION_MAX_AGE_MS = 216e5;
	const SESSION_LIMIT_MS = 45e3;
	const SESSION_BUILD_LIMIT_MS = 18e4;
	const REVOKE_LIMIT_MS = 15e3;
	const SHUTDOWN_LIMIT_MS = 3e3;
	const MEMBERSHIP_LIMIT_MS = 1e4;
	const MEMBERSHIP_RETRY_MS = 3e5;
	const AUDIO_PIECE_BYTES = 10485760;
	const SONG_VERSION_REQUESTS = 6;
	const PAIRING_WAIT_MS = 1500;
	const PLAYED_PAIR_WAIT_MS = 3e3;
	const MAX_SONG_VERSIONS = 300;
	const loadYtmLibraries = async () => {
		const [yt, sabr, utils] = await Promise.all([
			Promise.resolve().then(() => /* @__PURE__ */ __toESM(require__folia_vendor_youtubei(), 1)),
			Promise.resolve().then(() => /* @__PURE__ */ __toESM(require_sabr_stream(), 1)),
			Promise.resolve().then(() => /* @__PURE__ */ __toESM(require_utils(), 1))
		]);
		return {
			Innertube: yt.Innertube,
			Constants: yt.Constants,
			Platform: yt.Platform,
			Parser: yt.Parser,
			YTNodes: yt.YTNodes,
			SabrStream: sabr.SabrStream,
			buildSabrFormat: utils.buildSabrFormat,
			EnabledTrackTypes: utils.EnabledTrackTypes
		};
	};
	const isUnauthorized = (error) => /status code 401\b/.test(String(error?.message));
	var AnsweredAsGuest = class extends Error {};
	const isSignedOut = (error) => error instanceof AnsweredAsGuest || isUnauthorized(error);
	const boundedText = (value, max) => typeof value === "string" && value.length > 0 && value.length <= max ? value : null;
	const entityId = (value) => typeof value === "string" && /^[\w-]{2,128}$/.test(value) ? value : null;
	const STANDARD_ITAG = 250;
	const STANDARD_BITRATE = 64e3;
	const STANDARD_FLOOR_BITRATE = 4e4;
	const ULTRA_ITAGS = Object.freeze([774, 141]);
	const bitrateOf = (format) => format.average_bitrate || format.bitrate || 0;
	const loudnessOf = (format, info) => [format.loudness_db, info.player_config?.audio_config?.loudness_db].find(Number.isFinite) ?? null;
	function pickAudioFormat(formats, level = "high") {
		const audio = formats.filter((format) => format.has_audio && !format.has_video && Number(format.content_length) > 0);
		const original = audio.filter((format) => !format.is_dubbed && !format.is_auto_dubbed && !format.is_drc && format.audio_track?.audio_is_default !== false);
		const every = original.length > 0 ? original : audio;
		if (level === "ultra") {
			const members = every.filter((format) => format.audio_quality === "AUDIO_QUALITY_HIGH");
			return ULTRA_ITAGS.map((itag) => members.find((format) => format.itag === itag)).find(Boolean);
		}
		const guests = every.filter((format) => !ULTRA_ITAGS.includes(format.itag));
		const offered = guests.length > 0 ? guests : every;
		if (level === "standard") {
			const audible = offered.filter((format) => bitrateOf(format) >= STANDARD_FLOOR_BITRATE);
			const opus = audible.filter((format) => /opus/i.test(String(format.mime_type)));
			const among = opus.length > 0 ? opus : audible;
			const nearest = among.find((format) => format.itag === STANDARD_ITAG) ?? [...among].sort((left, right) => Math.abs(bitrateOf(left) - STANDARD_BITRATE) - Math.abs(bitrateOf(right) - STANDARD_BITRATE))[0];
			if (nearest) return nearest;
		}
		return offered.sort((left, right) => (right.bitrate || 0) - (left.bitrate || 0))[0];
	}
	function createYtmApiBridge({ store, safeStorage, fetch, evaluate, language = () => "zh-CN", loadLibraries = loadYtmLibraries, now = Date.now, log = (...args) => console.log(...args), warn = (...args) => console.warn(...args), sessionLimitMs = SESSION_LIMIT_MS, randomKey = () => crypto.randomBytes(16).toString("hex"), audioUrl = void 0, onSignInWork = () => {}, mintToken = createYtmTokenMinter({
		fetch,
		evaluate,
		now
	}).mint, wait = (ms) => new Promise((resolve) => {
		setTimeout(resolve, ms);
	}), signInFolder = () => void 0, browserSignIn = createBrowserSignIn({
		now,
		log,
		warn
	}), browserName = desktopChromeName }) {
		const webRepo = createYtmWebSessionRepository({
			store,
			safeStorage,
			now,
			log,
			warn
		});
		let libraries = null;
		const library = () => {
			if (!libraries) {
				const loading = loadLibraries().then((loaded) => {
					loaded.Platform.shim.eval = (data) => evaluate(`(() => { ${data.output}\n })()`);
					loaded.Parser?.setParserErrorHandler?.(() => {});
					return loaded;
				});
				libraries = loading;
				loading.catch(() => {
					if (libraries === loading) libraries = null;
				});
			}
			return libraries;
		};
		const lazySession = (name, create, pagesIn = () => void 0) => {
			let current = null;
			return {
				get() {
					const lang = pagesIn();
					if (!current || current.lang !== lang || now() - current.at > (current.built ? SESSION_MAX_AGE_MS : SESSION_BUILD_LIMIT_MS)) {
						const holder = {
							promise: create(lang),
							at: now(),
							built: false,
							lang
						};
						current = holder;
						holder.promise.then(() => {
							holder.built = true;
							log(`[Ytm] The ${name} session${lang ? ` (pages in ${lang})` : ""} is ready after ${now() - holder.at}ms`);
						}, (error) => {
							if (current === holder) current = null;
							warn(`[Ytm] The ${name} session could not be built: ${describeError(error)}`);
						});
					}
					if (current.built) return current.promise;
					const building = current;
					let limit;
					return Promise.race([current.promise, new Promise((_, reject) => {
						limit = setTimeout(() => {
							reject(ytmError("network", "YouTube Music did not answer"));
							const told = building.slow;
							building.slow = true;
							if (!told) warn(`[Ytm] The ${name} session is not ready ${now() - building.at}ms after its build began; requests stop waiting for it`);
						}, sessionLimitMs);
					})]).finally(() => clearTimeout(limit));
				},
				reset() {
					current = null;
				}
			};
		};
		const pageLanguage = () => PAGE_LANGUAGES[language()];
		const guestSession = lazySession("guest", async (lang) => {
			const { Innertube } = await library();
			return Innertube.create({
				lang,
				retrieve_player: false,
				fetch
			});
		}, pageLanguage);
		const playerSession = lazySession("player", async () => {
			const { Innertube } = await library();
			return Innertube.create({
				retrieve_player: true,
				fetch
			});
		});
		const ownershipSignal = new AsyncLocalStorage();
		const accountFetch = guardAccountHeaders((input, init) => {
			const signal = ownershipSignal.getStore();
			return fetch(input, signal ? {
				...init,
				signal
			} : init);
		});
		const createWebSession = async (lang, { cookie, userAgent }, player = false) => {
			const { Innertube } = await library();
			return Innertube.create({
				lang,
				cookie,
				retrieve_player: player,
				fetch: accountFetch,
				user_agent: userAgent
			});
		};
		const webSession = lazySession("web", (lang) => createWebSession(lang, webRepo.get()), pageLanguage);
		const memberSession = lazySession("member", () => createWebSession(void 0, webRepo.get(), true));
		const audio = createYtmAudio({
			loadPlan: (videoId, failed, level) => loadPlan(videoId, failed, level),
			urlOf: audioUrl,
			now,
			randomKey,
			log,
			warn
		});
		const forgetWeb = () => {
			webRepo.clear();
			webSession.reset();
			memberSession.reset();
			audio.clear(ACCOUNT_ROUTE);
		};
		const askWeb = async (web, endpoint, body) => {
			const { data } = await web.actions.execute(endpoint, {
				client: "YTMUSIC",
				parse: false,
				...body
			});
			if (webPages.signedInMarkOf(data) === "0") throw new AnsweredAsGuest("YouTube Music answered as to a guest");
			return data;
		};
		const browseWeb = (web, body) => askWeb(web, "/browse", body);
		const ownershipBySession = /* @__PURE__ */ new WeakMap();
		const readPlaylistOwnership = (web, session, id, signal, deadline) => {
			let reads = ownershipBySession.get(session);
			if (!reads) ownershipBySession.set(session, reads = /* @__PURE__ */ new Map());
			const previous = reads.get(id);
			if (previous && now() < previous.expiresAt) return Promise.race([previous.result, deadline]);
			const detail = ownershipSignal.run(signal, () => browseWeb(web, { browseId: `VL${id}` })).then((data) => webPages.signedInMarkOf(data) === "1" ? webPages.playlistOwnershipOf(data) : void 0).catch(() => void 0);
			const result = Promise.race([detail, deadline]).then((owned) => {
				if (owned === void 0) {
					if (previous) reads.set(id, previous);
					else reads.delete(id);
					return previous?.owned;
				}
				reading.owned = owned;
				reading.expiresAt = now() + PLAYLIST_OWNERSHIP_TTL_MS;
				return owned;
			});
			const reading = {
				expiresAt: Infinity,
				result,
				owned: previous?.owned
			};
			reads.set(id, reading);
			return result;
		};
		const changeWeb = async (web, endpoint, body) => {
			const data = await askWeb(web, endpoint, body);
			if (webPages.signedInMarkOf(data) !== "1") {
				warn(`[Ytm] The answer to ${endpoint} is not marked as given to the account; the change is not taken for made`);
				throw ytmError("unavailable", "YouTube Music did not answer as the account");
			}
			return data;
		};
		const withWeb = async (run) => {
			const stored = webRepo.get();
			if (!stored) throw ytmError("auth-required", "Sign in to YouTube Music");
			const overtaken = () => ytmError("unavailable", "YouTube Music sign-in changed during the request");
			const web = await webSession.get();
			if (webRepo.get() !== stored) throw overtaken();
			let answer;
			try {
				answer = await run(web);
			} catch (error) {
				if (!isSignedOut(error)) throw error;
				if (webRepo.get() !== stored) throw overtaken();
				const refusedAgain = await askWeb(web, "/account/accounts_list").then(() => false, isSignedOut);
				if (webRepo.get() !== stored) throw overtaken();
				if (!refusedAgain) {
					warn("[Ytm] A request was not answered as the account, the account itself still is; the web sign-in is kept");
					throw ytmError("unavailable", "YouTube Music did not answer as the account");
				}
				forgetWeb();
				warn("[Ytm] Google no longer accepts the stored web sign-in; it was removed");
				throw ytmError("auth-required", "YouTube Music sign-in is no longer valid");
			}
			if (webRepo.get() !== stored) throw overtaken();
			return answer;
		};
		let membership = null;
		const readMembership = (anew = false) => {
			const stored = webRepo.get();
			if (!stored) return Promise.resolve();
			const last = membership?.of === stored ? membership : null;
			if (last && (now() - last.at < MEMBERSHIP_RETRY_MS || last.answered && !anew)) return last.read;
			const reading = {
				of: stored,
				at: now(),
				answered: false
			};
			reading.read = withWeb((web) => askWeb(web, "/account/account_menu")).then((menu) => {
				if (webRepo.get() !== stored) return;
				const premium = webPages.signedInMarkOf(menu) === "1" ? webPages.premiumFromMenu(menu) : void 0;
				if (premium === void 0) {
					warn("[Ytm] The account menu does not say whether the account has Premium; what is stored stays");
					return;
				}
				reading.answered = true;
				const changed = Boolean(stored.user.premium) !== premium;
				webRepo.setPremium(premium);
				log(`[Ytm] The account menu says Premium: ${premium ? "yes" : "no"}${changed ? ", which is stored in place of what was" : ""}`);
			}, (error) => {
				warn(`[Ytm] Whether the account has Premium could not be read: ${describeError(error)}`);
			});
			membership = reading;
			return reading.read;
		};
		const revoke = async (credentials) => {
			try {
				const url = new URL(REVOKE_URL);
				url.searchParams.set("token", credentials.refresh_token);
				const response = await fetch(url, {
					method: "POST",
					signal: AbortSignal.timeout(REVOKE_LIMIT_MS)
				});
				if (!response.ok) warn(`[Ytm] The grant of the device sign-in could not be given back to Google (status ${response.status})`);
			} catch {
				warn("[Ytm] Google could not be reached to give back the grant of the device sign-in");
			}
		};
		const planAs = async ({ route, yt, ask, clientInfo, poToken, level }) => {
			const { SabrStream, buildSabrFormat, EnabledTrackTypes } = await library();
			let info;
			try {
				info = await ask();
			} catch (error) {
				if (isUnauthorized(error) || toErrorResult(error).error.code === "network") throw error;
				throw ytmError("not-playable", "YouTube Music cannot play this track", String(error?.message));
			}
			if (info.playability_status?.status !== "OK") {
				const { status, reason } = info.playability_status ?? {};
				const word = /^[A-Z_]{2,40}$/.test(status) ? ` (${status})` : "";
				throw ytmError("not-playable", `YouTube Music cannot play this track${word}`, [status, reason].filter(Boolean).join(": ") || "no playability status");
			}
			const formats = info.streaming_data?.adaptive_formats ?? [];
			const format = pickAudioFormat(formats, level);
			if (!format) throw level === "ultra" ? new NoUltraFormat() : ytmError("not-playable", "YouTube Music offered no audio for this track");
			const file = {
				route,
				level,
				itag: format.itag,
				bitrate: bitrateOf(format),
				loudnessDb: loudnessOf(format, info),
				mimeType: String(format.mime_type).split(";")[0],
				contentLength: Number(format.content_length)
			};
			if (format.url || format.signature_cipher || format.cipher) {
				const address = new URL(await format.decipher(yt.session.player));
				address.searchParams.set("pot", poToken);
				return {
					...file,
					async open() {
						const controller = new AbortController();
						const pieces = async function* () {
							for (let start = 0; start < file.contentLength;) {
								const end = Math.min(start + AUDIO_PIECE_BYTES, file.contentLength) - 1;
								const response = await fetch(address.href, {
									headers: { Range: `bytes=${start}-${end}` },
									signal: controller.signal
								});
								if (!response.ok || !response.body) {
									controller.abort();
									throw new Error(`YouTube Music audio answered ${response.status}`);
								}
								const from = start;
								for await (const chunk of response.body) {
									start += chunk.byteLength;
									yield chunk;
								}
								if (start === from) throw new Error("YouTube Music audio sent nothing");
							}
						};
						return {
							stream: ReadableStream.from(pieces()),
							abort: () => controller.abort()
						};
					}
				};
			}
			const streamingUrl = info.streaming_data?.server_abr_streaming_url;
			const ustreamerConfig = info.player_config?.media_common_config?.media_ustreamer_request_config?.video_playback_ustreamer_config;
			if (!streamingUrl || !ustreamerConfig) throw ytmError("not-playable", "YouTube Music offered no audio for this track");
			const serverAbrStreamingUrl = await yt.session.player.decipher(streamingUrl);
			return {
				...file,
				async open() {
					const sabrFormats = formats.map(buildSabrFormat);
					const stream = new SabrStream({
						fetch,
						formats: sabrFormats,
						serverAbrStreamingUrl,
						videoPlaybackUstreamerConfig: ustreamerConfig,
						clientInfo,
						poToken
					});
					const { audioStream } = await stream.start({
						audioFormat: sabrFormats[formats.indexOf(format)],
						enabledTrackTypes: EnabledTrackTypes.AUDIO_ONLY,
						stallDetectionMs: 15e3,
						maxRetries: 3
					});
					return {
						stream: audioStream,
						abort: () => stream.abort()
					};
				}
			};
		};
		const webPlan = async (videoId, level) => {
			const [yt, poToken, { Constants }] = await Promise.all([
				playerSession.get(),
				mintToken(videoId),
				library()
			]);
			const client = Constants.CLIENTS.YTMUSIC;
			return planAs({
				route: "web",
				yt,
				poToken,
				level,
				ask: () => yt.getBasicInfo(videoId, {
					client: "YTMUSIC",
					po_token: poToken
				}),
				clientInfo: {
					clientName: Number(Constants.CLIENT_NAME_IDS[client.NAME]),
					clientVersion: client.VERSION
				}
			});
		};
		const memberPlan = async (videoId, level) => {
			const stored = webRepo.get();
			if (!stored) throw ytmError("auth-required", "Nobody is signed in to YouTube Music");
			if (level === "ultra" && !stored.user.premium) throw ytmError("unavailable", "The YouTube Music account is not stored as having Premium");
			const [yt, poToken, { Constants }] = await Promise.all([
				memberSession.get(),
				mintToken(videoId),
				library()
			]);
			if (webRepo.get() !== stored) throw ytmError("unavailable", "YouTube Music sign-in changed during the request");
			const client = Constants.CLIENTS.YTMUSIC;
			return planAs({
				route: ACCOUNT_ROUTE,
				yt,
				poToken,
				level,
				ask: () => yt.getBasicInfo(videoId, {
					client: "YTMUSIC",
					po_token: poToken
				}),
				clientInfo: {
					clientName: Number(Constants.CLIENT_NAME_IDS[client.NAME]),
					clientVersion: client.VERSION
				}
			}).catch((error) => {
				if (error instanceof NoUltraFormat) readMembership(true);
				throw error;
			});
		};
		const loadMemberPlan = async (videoId, failed) => {
			const startedAt = now();
			const before = failed ? ` (after a broken ${failed.route} download)` : "";
			try {
				const made = await memberPlan(videoId, "ultra");
				log(`[Ytm] Plan for ${videoId} at ultra: the ${ACCOUNT_ROUTE} route, itag ${made.itag} at ${Math.round(made.bitrate / 1e3)} kbit/s, ${now() - startedAt}ms${before}`);
				return made;
			} catch (error) {
				warn(`[Ytm] No plan for ${videoId} at ultra after ${now() - startedAt}ms (${ACCOUNT_ROUTE}: ${describeError(error)})${before}`);
				throw error;
			}
		};
		async function loadPlan(videoId, failed, level) {
			if (level === "ultra") return loadMemberPlan(videoId, failed);
			const routes = [webPlan, memberPlan];
			if (failed?.route === "web") routes.reverse();
			let guestError;
			let accountError;
			const startedAt = now();
			const before = failed ? [`after a broken ${failed.route} download`] : [];
			for (const plan of routes) {
				const name = plan === webPlan ? "web" : ACCOUNT_ROUTE;
				if (plan === memberPlan && !webRepo.get()) {
					before.push(`${name}: nobody is signed in`);
					continue;
				}
				let made;
				try {
					made = await plan(videoId, level);
				} catch (error) {
					if (plan === webPlan) guestError = error;
					else accountError = error;
					before.push(`${name}: ${describeError(error)}`);
					continue;
				}
				log(`[Ytm] Plan for ${videoId} at ${level}: the ${name} route, itag ${made.itag} at ${Math.round(made.bitrate / 1e3)} kbit/s, ${now() - startedAt}ms${before.length ? ` (${before.join("; ")})` : ""}`);
				return made;
			}
			warn(`[Ytm] No plan for ${videoId} after ${now() - startedAt}ms (${before.join("; ")})`);
			throw accountError && webRepo.get() && !isUnauthorized(accountError) && /\(LOGIN_REQUIRED\)$/.test(String(guestError?.message)) ? accountError : guestError;
		}
		const webLibraryPage = (tabId, type) => async (params) => {
			if (params.continuation !== void 0 && !boundedText(params.continuation, 8192)) throw ytmError("invalid-response", "Invalid page token");
			return withWeb(async (web) => {
				const session = webRepo.get();
				const page = webPages.readGrid(await browseWeb(web, params.continuation ? { continuation: params.continuation } : { browseId: tabId }));
				const items = page.rows.map((row) => webPages.collectionFromRow(row)).filter((item) => item?.type === type);
				const unknown = type === "playlist" ? items.filter((item) => !item.isOwned && item.id.startsWith("PL") && entityId(item.id)) : [];
				if (unknown.length && session && webRepo.get() === session) {
					const previousReads = ownershipBySession.get(session);
					for (const item of unknown) {
						const owned = previousReads?.get(item.id)?.owned;
						if (owned !== void 0) item.isOwned = owned;
					}
					const controller = new AbortController();
					let limit;
					const deadline = new Promise((resolve) => {
						limit = setTimeout(() => {
							resolve(void 0);
							controller.abort();
						}, PLAYLIST_OWNERSHIP_WAIT_MS);
					});
					let next = 0;
					const checkNext = async () => {
						while (next < unknown.length && !controller.signal.aborted && webRepo.get() === session) {
							const item = unknown[next++];
							const owned = await readPlaylistOwnership(web, session, item.id, controller.signal, deadline);
							if (owned !== void 0) item.isOwned = owned;
						}
					};
					try {
						await Promise.all(Array.from({ length: Math.min(unknown.length, PLAYLIST_OWNERSHIP_REQUESTS) }, checkNext));
					} finally {
						clearTimeout(limit);
					}
				}
				return {
					items,
					...page.continuation ? { continuation: page.continuation } : {}
				};
			});
		};
		const albumPageId = (params) => {
			if (params.albumId === void 0) return void 0;
			const id = entityId(params.albumId);
			if (!id?.startsWith("MPRE")) throw ytmError("invalid-response", "Invalid album id");
			return id;
		};
		const listPage = (id, params) => albumPageId(params) ?? `VL${id}`;
		const playlistPageOf = (page, further, YTNodes, rowIds = [], trackCount) => {
			const left = [...rowIds];
			const withRow = (song) => {
				const at = left.findIndex((row) => row.videoId === song.id);
				const setVideoId = at < 0 ? "" : left.splice(at, 1)[0].setVideoId;
				return setVideoId ? {
					...song,
					setVideoId
				} : song;
			};
			const shelf = further ? void 0 : page.contents_memo?.getType(YTNodes.MusicPlaylistShelf)?.[0];
			const rows = [...further ? page.on_response_received_actions?.find((action) => action?.type === "AppendContinuationItemsAction")?.contents ?? [] : shelf?.contents ?? []];
			if (further && rows.length === 0) throw ytmError("invalid-response", "YouTube Music playlist page has no rows");
			if (!further && !shelf && trackCount > 0) throw ytmError("invalid-response", "YouTube Music playlist page has no rows");
			const next = rows.find((row) => row?.type === "ContinuationItem")?.endpoint?.payload?.token ?? shelf?.continuation;
			return {
				items: rows.map((row) => catalog.songFromListItem(row)).filter(Boolean).map(withRow),
				...typeof next === "string" && next ? { continuation: next } : {}
			};
		};
		const songOfWatchPage = (page, id, YTNodes) => {
			const entries = page.contents_memo?.getType(YTNodes.PlaylistPanelVideo) ?? [];
			const song = catalog.songFromQueueItem(entries.find((entry) => entry.video_id === id));
			if (!song) return null;
			delete song.officialVideo;
			return song;
		};
		const songVersions = /* @__PURE__ */ new Map();
		const songVersionOf = (videoId) => {
			if (!songVersions.has(videoId)) {
				const asked = withWeb(async (web) => {
					const { Parser, YTNodes } = await library();
					const page = Parser.parseResponse(await askWeb(web, "/next", { videoId }));
					const pairs = page.contents_memo?.getType(YTNodes.PlaylistPanelVideoWrapper) ?? [];
					if (!(pairs.some((pair) => pair?.primary?.video_id === videoId) || (page.contents_memo?.getType(YTNodes.PlaylistPanelVideo) ?? []).some((entry) => entry.video_id === videoId))) throw ytmError("invalid-response", "The watch page does not hold the track");
					return catalog.songFromQueueItem(songVersion.songEntryOf(pairs, videoId));
				});
				songVersions.set(videoId, asked);
				asked.then((song) => {
					if (song && !songVersions.has(song.id)) songVersions.set(song.id, Promise.resolve(null));
				}, () => {
					if (songVersions.get(videoId) === asked) songVersions.delete(videoId);
				});
			}
			return songVersions.get(videoId);
		};
		const shownFor = /* @__PURE__ */ new Map();
		const rowVideos = /* @__PURE__ */ new Map();
		const listedVideos = /* @__PURE__ */ new Set();
		const songsOfVideos = async (videos, found = /* @__PURE__ */ new Map()) => {
			for (let at = 0; at < videos.length && webRepo.get(); at += SONG_VERSION_REQUESTS) {
				const batch = videos.slice(at, at + SONG_VERSION_REQUESTS);
				(await Promise.allSettled(batch.map(songVersionOf))).forEach((asked, index) => {
					if (asked.status === "fulfilled") found.set(batch[index], asked.value);
					else warn(`[Ytm] The song of the track ${batch[index]} could not be asked for: ${describeError(asked.reason)}; it is shown as the list has it`);
				});
			}
			return found;
		};
		const songsIn = (found) => [...found.values()].filter(Boolean).length;
		const pairedRows = async (songs) => {
			const videos = [...new Set(songs.filter((song) => song.officialVideo).map((song) => song.id))];
			videos.forEach((id) => listedVideos.add(id));
			const found = /* @__PURE__ */ new Map();
			const asking = songsOfVideos(videos, found);
			let limit;
			const inTime = await Promise.race([asking.then(() => true), new Promise((resolve) => {
				limit = setTimeout(resolve, PAIRING_WAIT_MS, false);
			})]).finally(() => clearTimeout(limit));
			if (videos.length > 0 && webRepo.get()) {
				const late = videos.length - found.size;
				const shown = songsIn(found);
				log(`[Ytm] ${videos.length} music video(s) in a list, ${shown} shown as their song${inTime ? "" : `; ${late} not answered within ${PAIRING_WAIT_MS}ms are shown as they are and asked on`}`);
				if (!inTime) asking.then((all) => log(`[Ytm] The ${late} music video(s) a list showed as they are were asked on: ${songsIn(all) - shown} more have a song, shown from the next read`));
			}
			return songs.map(({ officialVideo, ...song }) => {
				const version = officialVideo ? found.get(song.id) : void 0;
				if (!version) return { song };
				shownFor.set(version.id, /* @__PURE__ */ new Set([...shownFor.get(version.id) ?? [], song.id]));
				if (song.setVideoId) rowVideos.set(song.setVideoId, song.id);
				return {
					song: song.setVideoId ? {
						...version,
						setVideoId: song.setVideoId
					} : version,
					video: song
				};
			});
		};
		const oneRowEach = () => {
			const firstPaired = /* @__PURE__ */ new Map();
			return ({ song, video }) => {
				const paired = firstPaired.get(song.id);
				if (paired === void 0) firstPaired.set(song.id, Boolean(video));
				return paired === void 0 || !paired && !video;
			};
		};
		const asShown = async (songs) => (await pairedRows(songs)).filter(oneRowEach()).map((row) => row.song);
		const searchShelfOf = async (params, type) => {
			const guest = await guestSession.get();
			if (params.continuation !== void 0) {
				if (!boundedText(params.continuation, 8192)) throw ytmError("invalid-response", "Invalid page token");
				return (await guest.actions.execute("/search", {
					continuation: params.continuation,
					client: "YTMUSIC",
					parse: true
				})).continuation_contents;
			}
			const query = boundedText(typeof params.query === "string" ? params.query.trim() : null, 200);
			if (!query) throw ytmError("invalid-response", "Search query is missing");
			return ((await guest.music.search(query, { type })).contents ?? []).find((section) => section?.type === "MusicShelf");
		};
		const continuationOf = (shelf) => typeof shelf?.continuation === "string" && shelf.continuation ? { continuation: shelf.continuation } : {};
		const playedSongs = /* @__PURE__ */ new Map();
		const playedSongOf = (videoId) => {
			if (!listedVideos.has(videoId) || !webRepo.get()) return Promise.resolve(null);
			if (!playedSongs.has(videoId)) {
				let limit;
				playedSongs.set(videoId, Promise.race([songVersionOf(videoId), new Promise((resolve) => {
					limit = setTimeout(resolve, PLAYED_PAIR_WAIT_MS, void 0);
				})]).catch(() => void 0).finally(() => clearTimeout(limit)).then((song) => {
					if (song) log(`[Ytm] ${videoId} is a music video a list showed as itself; its song ${song.id} is played in its place`);
					else if (song === void 0) warn(`[Ytm] The song of the music video ${videoId} was not known within ${PLAYED_PAIR_WAIT_MS}ms; it is played as itself this run`);
					return song ?? null;
				}));
			}
			return playedSongs.get(videoId);
		};
		const songInLanguage = async (params, hl) => {
			const id = typeof params.id === "string" && tiles.VIDEO_ID.test(params.id) ? params.id : null;
			if (!id) throw ytmError("invalid-response", "Invalid track id");
			const { Constants, Parser, YTNodes } = await library();
			const { NAME: clientName, VERSION: clientVersion } = Constants.CLIENTS.YTMUSIC;
			const response = await fetch(WATCH_URL, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					context: { client: {
						clientName,
						clientVersion,
						hl
					} },
					videoId: id
				})
			});
			if (!response.ok) throw ytmError("unavailable", "YouTube Music song details are unavailable");
			return songOfWatchPage(Parser.parseResponse(await response.json()), id, YTNodes);
		};
		const accountAnswer = (user) => ({
			id: user.id,
			nickname: user.nickname,
			avatarUrl: user.avatarUrl,
			vipType: user.premium ? 1 : 0
		});
		const webSignIn = createYtmWebSignIn({
			browser: browserSignIn,
			profileDir: signInFolder,
			browserName,
			now,
			log,
			warn,
			onLeaving: onSignInWork,
			async accountOf(signIn) {
				const { data } = await (await createWebSession(pageLanguage(), signIn)).actions.execute("/account/accounts_list", {
					client: "YTMUSIC",
					parse: false
				});
				if (webPages.signedInMarkOf(data) !== "1") throw ytmError("unavailable", "YouTube Music did not take the sign-in", void 0, SIGN_IN_REASONS.NOT_TAKEN);
				const user = webPages.accountFromList(data);
				if (!user) throw ytmError("invalid-response", "YouTube Music account is missing", void 0, SIGN_IN_REASONS.ACCOUNT_MISSING);
				return user;
			},
			keep(signIn) {
				const savedWeb = webRepo.get();
				webRepo.set(signIn);
				webSession.reset();
				memberSession.reset();
				if (savedWeb) audio.clear(ACCOUNT_ROUTE);
			}
		});
		const webExplore = createWebExplore({
			browse: (body) => withWeb((web) => browseWeb(web, body)),
			log,
			warn
		});
		let lookedForDeviceSignIn = false;
		const giveUpDeviceSignIn = () => {
			const left = takeDeviceSignIn({
				store,
				safeStorage
			});
			if (!left) return;
			if (!left.credentials) {
				warn("[Ytm] A device sign-in of an earlier version was stored with no grant that could be read; it was removed, and nothing was given back to Google");
				return;
			}
			revoke(left.credentials);
			log("[Ytm] A device sign-in of an earlier version was stored; it was removed, and its grant is given back to Google");
		};
		const handlers = {
			web_login_start: () => webSignIn.start(),
			async web_login_check() {
				const { state, user, ...failure } = webSignIn.check();
				if (state === "confirmed") {
					let limit;
					await Promise.race([readMembership(), new Promise((resolve) => {
						limit = setTimeout(resolve, MEMBERSHIP_LIMIT_MS);
					})]).finally(() => clearTimeout(limit));
				}
				return {
					state,
					...user ? { account: accountAnswer(webRepo.get()?.user ?? user) } : {},
					...failure
				};
			},
			async web_login_open() {
				return {};
			},
			async web_login_cancel() {
				webSignIn.cancel();
				return {};
			},
			async login_status() {
				const user = webRepo.get()?.user;
				if (user) return accountAnswer(user);
				if (webRepo.unreadable()) throw ytmError("unavailable", "The stored YouTube Music sign-in cannot be read now");
				return null;
			},
			async logout() {
				webSignIn.cancel("signed out");
				const saved = webRepo.get();
				forgetWeb();
				webSignIn.sweep();
				log(`[Ytm] Signed out${saved ? "" : " (nobody was signed in)"}`);
				return true;
			},
			async search_songs(params) {
				const shelf = await searchShelfOf(params, "song");
				return {
					items: await asShown((shelf?.contents ?? []).map((item) => catalog.songFromListItem(item)).filter(Boolean)),
					...continuationOf(shelf)
				};
			},
			async search_albums(params) {
				const shelf = await searchShelfOf(params, "album");
				return {
					items: (shelf?.contents ?? []).map((item) => catalog.albumFromSearchItem(item)).filter(Boolean),
					...continuationOf(shelf)
				};
			},
			async search_playlists(params) {
				const shelf = await searchShelfOf(params, "playlist");
				return {
					items: (shelf?.contents ?? []).map((item) => catalog.playlistFromSearchItem(item)).filter(Boolean),
					...continuationOf(shelf)
				};
			},
			async song_detail(params) {
				const id = typeof params.id === "string" && tiles.VIDEO_ID.test(params.id) ? params.id : null;
				if (!id) throw ytmError("invalid-response", "Invalid track id");
				const [guest, { YTNodes }] = await Promise.all([guestSession.get(), library()]);
				return songOfWatchPage(await guest.actions.execute("/next", {
					videoId: id,
					client: "YTMUSIC",
					parse: true
				}), id, YTNodes);
			},
			song_detail_en: (params) => songInLanguage(params, "en"),
			song_detail_zh: (params) => songInLanguage(params, "zh-CN"),
			async lyrics(params) {
				const id = typeof params.id === "string" && tiles.VIDEO_ID.test(params.id) ? params.id : null;
				if (!id) throw ytmError("invalid-response", "Invalid track id");
				const watch = await (await guestSession.get()).actions.execute("/next", {
					videoId: id,
					client: "YTMUSIC",
					parse: false
				});
				const browseId = catalog.lyricsBrowseId(watch.data);
				if (!browseId) return null;
				const response = await fetch(MOBILE_BROWSE_URL, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						context: { client: MOBILE_CLIENT },
						browseId
					})
				});
				if (!response.ok) throw ytmError("unavailable", "YouTube Music lyrics are unavailable");
				const mainText = catalog.lrcFromLyricsPage(await response.json());
				return mainText ? { mainText } : null;
			},
			async album(params) {
				const id = entityId(params.id);
				if (!id?.startsWith("MPRE")) throw ytmError("invalid-response", "Invalid album id");
				const guest = await guestSession.get();
				const album = catalog.albumFromPage(await guest.music.getAlbum(id), id);
				return {
					...album,
					items: await asShown(album.items)
				};
			},
			async artist(params) {
				const id = entityId(params.id);
				if (!id?.startsWith("UC")) throw ytmError("invalid-response", "Invalid artist id");
				const [guest, { YTNodes }] = await Promise.all([guestSession.get(), library()]);
				const { albumShelves, songs, ...artist } = catalog.artistFromPage(await guest.music.getArtist(id), id);
				const self = [{
					id,
					name: artist.collection.name
				}];
				const shelves = await Promise.all(albumShelves.map(async (shelf) => {
					if (!shelf.more) return shelf.items;
					try {
						const full = ((await shelf.more.call(guest.actions, {
							client: "YTMUSIC",
							parse: true
						})).contents_memo?.getType(YTNodes.MusicTwoRowItem) ?? []).map((item) => catalog.albumFromCard(item, self)).filter(Boolean);
						return full.length > 0 ? full : shelf.items;
					} catch {
						return shelf.items;
					}
				}));
				const albums = [...new Map(shelves.flat().map((album) => [album.id, album])).values()];
				return {
					...artist,
					songs: await asShown(songs),
					albums
				};
			},
			async playlist(params) {
				const id = entityId(params.id);
				if (!id) throw ytmError("invalid-response", "Invalid playlist id");
				if (params.continuation !== void 0 && !boundedText(params.continuation, 8192)) throw ytmError("invalid-response", "Invalid page token");
				return withWeb(async (web) => {
					const { Parser, YTNodes } = await library();
					const data = await browseWeb(web, params.continuation ? { continuation: params.continuation } : { browseId: `VL${id}` });
					const trackCount = params.continuation ? void 0 : webPages.playlistCountOf(data);
					const page = playlistPageOf(Parser.parseResponse(data), Boolean(params.continuation), YTNodes, webPages.playlistRowsOf(data), trackCount);
					const read = {
						...page,
						items: await asShown(page.items)
					};
					if (params.continuation) return read;
					log(`[Ytm] Playlist page: ${read.items.length} song(s), ${read.items.filter((song) => song.setVideoId).length} with the id of their row`);
					return trackCount === void 0 ? read : {
						...read,
						trackCount
					};
				});
			},
			async public_playlist(params) {
				const id = entityId(params.id);
				if (!id) throw ytmError("invalid-response", "Invalid playlist id");
				if (params.continuation !== void 0 && !boundedText(params.continuation, 8192)) throw ytmError("invalid-response", "Invalid page token");
				const [guest, { YTNodes }] = await Promise.all([guestSession.get(), library()]);
				const page = await guest.actions.execute("/browse", {
					...params.continuation ? { continuation: params.continuation } : { browseId: `VL${id}` },
					client: "YTMUSIC",
					parse: true
				});
				const read = playlistPageOf(page, Boolean(params.continuation), YTNodes);
				return {
					...read,
					items: await asShown(read.items)
				};
			},
			user_playlists: webLibraryPage(PLAYLISTS_TAB, "playlist"),
			user_albums: webLibraryPage(ALBUMS_TAB, "album"),
			async explore(params) {
				if (params.continuation !== void 0 && !boundedText(params.continuation, 8192)) throw ytmError("invalid-response", "Invalid page token");
				if (params.surface === 'recommendations') {
        return withWeb(web => homeRecommendations(body => browseWeb(web, body), log, now, isSignedOut));
      }
      const homeOwner = webRepo.get();
      const read = await webExplore.page(params.continuation);
      // Folia's wall stops requesting more once it has enough tiles. Read small groups of
      // native shelves so song-heavy first pages do not crowd out all recommendations.
      const visited = new Set([params.continuation]);
      for (let i = 1; i < 3 && read.continuation && !visited.has(read.continuation)
        && !read.continuation.startsWith('FEmusic_'); i++) {
        visited.add(read.continuation);
        if (homeOwner !== webRepo.get()) throw ytmError('unavailable', 'YouTube Music account changed');
        try {
          const more = await webExplore.page(read.continuation);
          read.sections.push(...more.sections);
          read.continuation = more.continuation;
        } catch (error) {
          if (homeOwner !== webRepo.get() || toErrorResult(error).error.code === 'auth-required' || !read.sections.length) throw error;
          break;
        }
      }
      
				const rows = await pairedRows(read.sections.flatMap((section) => section.items.filter((item) => item.kind === "song").map((item) => item.song)));
				const sections = read.sections.map((section) => {
					const isFirst = oneRowEach();
					return {
						...section,
						items: section.items.flatMap((item) => {
							if (item.kind !== "song") return [item];
							const row = rows.shift();
							if (!isFirst(row)) return [];
							return [row.song.id === item.song.id ? {
								...item,
								song: row.song
							} : {
								kind: "song",
								song: row.song
							}];
						})
					};
				});
				return {
					...read,
					sections
				};
			},
			async mix(params) {
				const id = entityId(params.id);
				if (!id) throw ytmError("invalid-response", "Invalid mix id");
				if (params.videoId !== void 0 && !(typeof params.videoId === "string" && tiles.VIDEO_ID.test(params.videoId))) throw ytmError("invalid-response", "Invalid track id");
				const { Parser, YTNodes } = await library();
      const body = { playlistId: id, ...(params.videoId ? { videoId: params.videoId } : {}) };
      const readQueue = page => (page.contents_memo?.getType(YTNodes.PlaylistPanelVideo) ?? [])
        .map(entry => catalog.songFromQueueItem(entry)).filter(Boolean);
      // A song radio seeded by the FM keeps its public route. Personal lists must use
      // the signed-in identity even when the same list ID returns a public queue.
      const personal = id.startsWith('RD') && !id.startsWith('RDAMVM');
      const songs = personal ? await withWeb(async web => {
        try {
          const queue = readQueue(Parser.parseResponse(await askWeb(web, '/next', body)));
          if (queue.length) return queue;
        } catch (error) {
          if (isSignedOut(error) || toErrorResult(error).error.code === 'network') throw error;
        }
        const data = await browseWeb(web, { browseId: 'VL' + id });
        const tracks = playlistPageOf(Parser.parseResponse(data), false, YTNodes).items;
        if (!tracks.length) throw ytmError('unavailable', 'YouTube Music returned an empty account mix');
        return tracks;
      }) : readQueue(await (await guestSession.get()).actions.execute('/next', { ...body, client: 'YTMUSIC', parse: true }));
      const rows = await pairedRows(songs);
      const isSeed = (row) => Boolean(params.videoId) && row.video?.id === params.videoId;
				const seedSong = rows.find(isSeed)?.song.id;
				const items = rows.map((row) => isSeed(row) ? { song: row.video } : row).filter((row) => row.song.id !== seedSong).filter(oneRowEach()).map((row) => row.song);
				log(`[Ytm] Mix ${id}: ${items.length} song(s)`);
				return { items };
			},
			async playlist_edit(params) {
				const id = entityId(params.id);
				const videoIds = typeof params.videoIds === "string" ? params.videoIds.split(",") : [];
				const rowIds = params.setVideoIds === void 0 ? videoIds.map(() => "") : typeof params.setVideoIds === "string" ? params.setVideoIds.split(",") : [];
				if (!id || ACCOUNT_LISTS.includes(id) || params.action !== "add" && params.action !== "remove" || videoIds.length === 0 || videoIds.length > MAX_EDITED_SONGS || !videoIds.every((videoId) => tiles.VIDEO_ID.test(videoId)) || params.action === "add" && params.setVideoIds !== void 0 || rowIds.length !== videoIds.length || !rowIds.every((rowId) => rowId === "" || webPages.ROW_ID.test(rowId))) throw ytmError("invalid-response", "Invalid playlist change");
				const actions = videoIds.map((videoId, index) => params.action === "add" ? {
					action: "ACTION_ADD_VIDEO",
					addedVideoId: videoId,
					dedupeOption: "DEDUPE_OPTION_DROP_DUPLICATE"
				} : rowIds[index] ? {
					action: "ACTION_REMOVE_VIDEO",
					setVideoId: rowIds[index],
					removedVideoId: rowVideos.get(rowIds[index]) ?? videoId
				} : {
					action: "ACTION_REMOVE_VIDEO_BY_VIDEO_ID",
					removedVideoId: videoId
				});
				return withWeb(async (web) => {
					const status = (await changeWeb(web, "/browse/edit_playlist", {
						playlistId: id,
						actions
					}))?.status;
					if (status !== "STATUS_SUCCEEDED") {
						const refusal = ytmError("unavailable", "YouTube Music did not change the playlist", typeof status === "string" ? status : "no status");
						warn(`[Ytm] Playlist change refused: ${describeError(refusal)}`);
						throw refusal;
					}
					const named = rowIds.filter(Boolean).length;
					log(`[Ytm] Playlist change: ${params.action} ${videoIds.length} song(s)${named ? `, ${named} by the id of their row` : ""}`);
					return true;
				});
			},
			async list_save(params) {
				const id = entityId(params.id);
				if (!id || id === "LM" || params.saved !== "true" && params.saved !== "false") throw ytmError("invalid-response", "Invalid list change");
				const saved = params.saved === "true";
				const browseId = listPage(id, params);
				if (await withWeb(async (web) => {
					const page = await browseWeb(web, { browseId });
					const shown = webSaves.savedStateOf(page);
					if (shown === void 0) throw ytmError("invalid-response", "YouTube Music does not offer to save this list");
					if (shown === saved) return true;
					const command = webSaves.saveCommandOf(page, saved);
					if (!command && browseId !== `VL${id}`) {
						warn(`[Ytm] The save button on the album page of list ${id} names no like; nothing is sent`);
						throw ytmError("invalid-response", "YouTube Music does not offer to save this list");
					}
					if (!command) warn(`[Ytm] The save button of list ${id} names no like; the list's own id is used`);
					else if (command.playlistId !== id) log(`[Ytm] List ${id} is changed as list ${command.playlistId}, which its save button names`);
					await changeWeb(web, saved ? "/like/like" : "/like/removelike", {
						target: { playlistId: command?.playlistId ?? id },
						...command?.params ? { params: command.params } : {}
					});
					return false;
				})) {
					log(`[Ytm] List ${id} is already ${saved ? "in" : "out of"} the library; nothing was sent`);
					return true;
				}
				return withWeb(async (web) => {
					for (let checks = 1; checks <= SAVE_CHECKS; checks += 1) {
						await wait(SAVE_CHECK_MS);
						if (await browseWeb(web, { browseId }).then(webSaves.savedStateOf, (error) => {
							if (isSignedOut(error)) throw error;
						}) !== saved) continue;
						log(`[Ytm] List ${id} ${saved ? "saved to" : "taken out of"} the library (shown after ${checks} read(s))`);
						return true;
					}
					const refusal = ytmError("unavailable", "YouTube Music did not change the list");
					warn(`[Ytm] List ${id} still ${saved ? "not " : ""}in the library after ${SAVE_CHECKS} reads of its page`);
					throw refusal;
				});
			},
			async list_saved(params) {
				const id = entityId(params.id);
				if (!id) throw ytmError("invalid-response", "Invalid list id");
				const browseId = listPage(id, params);
				return withWeb(async (web) => {
					const saved = webSaves.savedStateOf(await browseWeb(web, { browseId }));
					if (saved === void 0) throw ytmError("invalid-response", "YouTube Music did not say whether the list is saved");
					log(`[Ytm] List ${id} is ${saved ? "" : "not "}in the library`);
					return { saved };
				});
			},
			async song_like(params) {
				const id = typeof params.id === "string" && tiles.VIDEO_ID.test(params.id) ? params.id : null;
				if (!id || params.liked !== "true" && params.liked !== "false") throw ytmError("invalid-response", "Invalid song like");
				const liked = params.liked === "true";
				return withWeb(async (web) => {
					for (const videoId of liked ? [id] : [...shownFor.get(id) ?? [], id]) await changeWeb(web, liked ? "/like/like" : "/like/removelike", { target: { videoId } });
					log(`[Ytm] Song ${id} ${liked ? "liked" : "no longer liked"}`);
					return true;
				});
			},
			async played_as(params) {
				const id = typeof params.id === "string" && tiles.VIDEO_ID.test(params.id) ? params.id : null;
				if (!id) throw ytmError("invalid-response", "Invalid track id");
				return { song: await playedSongOf(id) };
			},
			async song_versions(params) {
				const ids = typeof params.ids === "string" ? [...new Set(params.ids.split(","))] : [];
				if (ids.length === 0 || ids.length > MAX_SONG_VERSIONS || !ids.every((id) => tiles.VIDEO_ID.test(id))) throw ytmError("invalid-response", "Invalid song ids");
				const unknown = ids.filter((id) => !songVersions.has(id)).length;
				const found = await songsOfVideos(ids);
				log(`[Ytm] ${ids.length} recorded track(s) asked about (${unknown} of them asked of YouTube): ${songsIn(found)} shown as their song, ${ids.length - found.size} not answered`);
				return { songs: Object.fromEntries(found) };
			},
			async audio(params) {
				readMembership();
				return audio.issue(params.id, YTM_AUDIO_LEVELS.includes(params.quality) ? params.quality : "high");
			}
		};
		return {
			async request(operation, params = {}) {
				if (typeof operation !== "string" || !YTM_OPERATIONS.includes(operation)) return {
					ok: false,
					error: {
						code: "unsupported",
						message: "Unsupported YouTube Music operation"
					}
				};
				if (params === null || typeof params !== "object" || Array.isArray(params)) return {
					ok: false,
					error: {
						code: "invalid-response",
						message: "Invalid YouTube Music request"
					}
				};
				webSignIn.sweepIfLeft();
				if (!lookedForDeviceSignIn) {
					lookedForDeviceSignIn = true;
					try {
						giveUpDeviceSignIn();
					} catch (error) {
						warn(`[Ytm] The device sign-in of an earlier version could not be removed: ${describeError(error)}`);
					}
				}
				try {
					return {
						ok: true,
						data: await handlers[operation](params)
					};
				} catch (error) {
					if (!(error instanceof YtmError) && operation !== "audio") warn(`[Ytm] ${operation} failed: ${describeError(error)}`);
					return toErrorResult(error);
				}
			},
			handleAudioRequest: (request) => audio.handle(request),
			serveAudio: (read) => audio.serve(read),
			shutdown() {
				const leaving = webSignIn.quit();
				return leaving && Promise.race([leaving, wait(SHUTDOWN_LIMIT_MS)]);
			}
		};
	}
	module.exports = {
		YTM_OPERATIONS,
		createYtmApiBridge,
		pickAudioFormat
	};
}));
//#endregion
//#region sources/ytm/main/sandbox.cjs
var require_sandbox = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const PARTITION = "folia-ytm-sandbox";
	const ORIGIN = "https://www.youtube.com/";
	const BLANK_PAGE = "<!DOCTYPE html><html lang=\"en\"><head><title></title></head><body></body></html>";
	const DEAD_PROXY = {
		proxyRules: "socks5://127.0.0.1:1",
		proxyBypassRules: "<-loopback>"
	};
	function createYtmSandbox({ session, hidden, isAllowed = () => true, timeoutMs = 15e3 }) {
		let opening = null;
		let configured = null;
		const configure = async (sandboxSession) => {
			const serve = (request) => request.url === ORIGIN ? new Response(BLANK_PAGE, { headers: { "content-type": "text/html" } }) : new Response(null, { status: 403 });
			sandboxSession.intercept("https", serve);
			sandboxSession.intercept("http", serve);
			sandboxSession.refusePermissions();
			await sandboxSession.setProxy(DEAD_PROXY);
		};
		const open = async () => {
			configured ??= configure(session);
			await configured;
			const window = hidden({
				session: PARTITION,
				backgroundThrottling: false
			});
			window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
			window.webContents.on("will-navigate", (event) => event.preventDefault());
			window.webContents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
			try {
				await window.loadURL(ORIGIN);
			} catch (error) {
				window.destroy();
				throw error;
			}
			return window;
		};
		const ensure = () => {
			if (!opening) {
				const attempt = open();
				opening = attempt;
				attempt.catch(() => {
					if (opening === attempt) opening = null;
				});
			}
			return opening;
		};
		const close = (attempt) => {
			if (opening === attempt) opening = null;
			attempt.then((window) => {
				if (!window.isDestroyed()) window.destroy();
			}).catch(() => {});
		};
		return {
			async evaluate(code) {
				if (!isAllowed()) throw new Error("YouTube Music sandbox is closed");
				let attempt = ensure();
				let window = await attempt;
				if (window.isDestroyed()) {
					if (opening === attempt) opening = null;
					attempt = ensure();
					window = await attempt;
				}
				let timer;
				try {
					return await Promise.race([window.webContents.executeJavaScript(code, false), new Promise((_resolve, reject) => {
						timer = setTimeout(() => {
							close(attempt);
							reject(/* @__PURE__ */ new Error("YouTube Music sandbox did not answer"));
						}, timeoutMs);
					})]);
				} finally {
					clearTimeout(timer);
				}
			},
			destroy() {
				if (opening) close(opening);
			}
		};
	}
	module.exports = { createYtmSandbox };
}));
//#endregion
//#region sources/ytm/main/index.ts
var import_ytmApiBridge = require_ytmApiBridge();
var import_sandbox = require_sandbox();
/** api.seal in the shape the session repository reads (Electron's safeStorage): what main.cjs handed in before. */
const sealAsSafeStorage = (seal) => ({
	isEncryptionAvailable: () => seal.available(),
	encryptString: (text) => Buffer.from(seal.seal(text), "base64"),
	decryptString: (sealed) => seal.open(sealed.toString("base64"))
});
const AUDIO_PATH = /^([A-Za-z0-9_-]{1,64})\/([a-z]{1,16})$/;
/** main 入口。 */
function activate(api) {
    // Only the sealed value produced by api.seal is persisted. The host assigns
    // this directory to this mod. No claims on the bundled provider's old data.
    const fsp = require("node:fs");
    const paths = require("node:path");
    const dataRoot = api.storage.paths.data;
    const sessionFile = paths.join(dataRoot, "plus-session.sealed");
    const sessionKey = "YTM_WEB_SESSION_V1";
    let closed = false;
    const plusStore = {
        get(key) {
            if (closed || key !== sessionKey) return undefined;
            try { return fsp.readFileSync(sessionFile, "utf8"); }
            catch (e) { if (e.code !== "ENOENT") throw e; }
        },
        set(key, value) {
            if (closed || key !== sessionKey) return;
            if (typeof value !== "string" || !value) throw new TypeError("Invalid sealed session");
            const temp = sessionFile + "." + require("node:crypto").randomUUID();
            try {
                fsp.writeFileSync(temp, value, {flag:"wx",mode:0o600});
                fsp.renameSync(temp, sessionFile);
            } finally { fsp.rmSync(temp, {force:true}); }
        },
        delete(key) {
            if (!closed && key === sessionKey) fsp.rmSync(sessionFile, {force:true});
        }
    };
	const sandbox = (0, import_sandbox.createYtmSandbox)({
		session: api.net.session("sandbox"),
		hidden: (options) => api.windows.hidden(options),
		isAllowed: () => api.windows.mainWindowPresent()
	});
	api.windows.onMainWindowChanged((present) => {
		if (!present) sandbox.destroy();
	});
	const network = api.net.session("music");
	let proxied = null;
	const settle = async () => {
		await bridge.shutdown();
	};
	let quitHold = null;
	let latestWork = null;
	const holdQuitFor = (work) => {
		latestWork = work;
		quitHold ??= api.onBeforeQuit(settle);
		const release = () => {
			if (latestWork !== work) return;
			latestWork = null;
			quitHold?.();
			quitHold = null;
		};
		work.then(release, release);
	};
	const bridge = (0, import_ytmApiBridge.createYtmApiBridge)({
		store: plusStore,
		safeStorage: sealAsSafeStorage(api.seal),
		fetch: async (input, init) => {
			proxied ??= network.setProxy({ mode: "system" }).catch(() => {});
			await proxied;
			if (typeof input === "string" || input instanceof URL) return network.fetch(input instanceof URL ? input.href : input, {
				...init,
				credentials: "omit"
			});
			const request = input;
			const body = request.method === "GET" || request.method === "HEAD" ? void 0 : await request.arrayBuffer();
			return network.fetch(request.url, {
				method: request.method,
				headers: Object.fromEntries(request.headers),
				...body && body.byteLength > 0 ? { body } : {},
				...init,
				credentials: "omit"
			});
		},
		evaluate: (code) => sandbox.evaluate(code),
		language: () => api.host.locale,
		signInFolder: () => paths.join(dataRoot, "plus-sign-in"),
		audioUrl: (videoId, level, key) => `${api.media.url("audio", `${videoId}/${level}`)}?once=${encodeURIComponent(key)}`,
		onSignInWork: holdQuitFor
	});
	api.media.serve("audio", (read) => {
		const match = AUDIO_PATH.exec(read.path);
		if (!match) return Response.error();
		return bridge.serveAudio({
			videoId: match[1],
			level: match[2],
			key: Object.hasOwn(read.query, "once") ? read.query.once : "",
			range: read.range
		});
	});
	api.rpc.handle("request", (operation, params) => bridge.request(String(operation), params && typeof params === "object" ? params : {}));
	api.onBeforeUnload(async () => {
        closed = true;
		sandbox.destroy();
		await settle();
	});
}
//#endregion
module.exports = activate;
