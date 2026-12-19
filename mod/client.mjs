//#region sources/ytm/client/ytmTransport.ts
let env = null;
/** Connects the transport to the host; the last one given is used. */
const connectYtmTransport = (next) => {
	env = next;
};
const host = () => {
	if (!env) throw new Error("[Ytm] the transport is not connected (activate has not run)");
	return env;
};
const CODES = /* @__PURE__ */ new Set([
	"auth-required",
	"unsupported",
	"not-public",
	"unavailable",
	"not-playable",
	"preview-only",
	"subscription-required",
	"region-restricted",
	"network",
	"invalid-response"
]);
const reasons = /* @__PURE__ */ new WeakSet();
/** The desktop side's reason an error of a YouTube Music request carries, or null. */
const ytmReasonOf = (error) => {
	const cause = error instanceof Error ? error.cause : void 0;
	return typeof cause === "object" && cause !== null && reasons.has(cause) ? cause.reason : null;
};
/** An error of the host's, with the bridge's code (or `invalid-response` for one the host does not know) and sentence. */
const ytmError = (code, message, reason) => {
	const known = code !== void 0 && CODES.has(code) ? code : "invalid-response";
	if (!reason) return host().error(known, message);
	const cause = Object.freeze({ reason });
	reasons.add(cause);
	return host().error(known, message, { cause });
};
async function requestYtm(operation, params = {}) {
	const transport = host();
	const startedAt = Date.now();
	let result;
	try {
		result = await transport.call("request", operation, params);
	} catch (error) {
		console.warn(`[Ytm] ${operation} did not reach the desktop app`, error);
		throw ytmError("network", "YouTube Music desktop request failed");
	}
	if (!result.ok) {
		console.warn(`[Ytm] ${operation} failed after ${Date.now() - startedAt}ms: ${result.error.code} (${result.error.message})`);
		throw ytmError(result.error.code, result.error.message, result.error.reason);
	}
	const items = result.data?.items;
	if (Array.isArray(items) && items.length === 0) console.log(`[Ytm] ${operation} returned no items`);
	return result.data;
}
//#endregion
//#region sources/ytm/client/ytmAccount.ts
const STORAGE_KEY = "account";
let store = null;
let premium = false;
let onChange = () => {};
/** Connects the note to the source's page store and reads what the last run kept. */
const connectYtmAccount = (next, changed) => {
	store = next;
	onChange = changed;
	premium = false;
	try {
		const { premium: kept, signIn } = JSON.parse(store.get(STORAGE_KEY) ?? "null") ?? {};
		premium = signIn !== "tv" && kept === true;
	} catch {}
	if (premium) console.log("[Ytm] The account as the last run knew it has Premium");
};
/** Notes the account as the desktop side names it (a `login_status` answer, or the one of a confirmed `web_login_check`); null for nobody signed in. */
const noteYtmAccount = (account) => {
	const before = premium;
	premium = Boolean(account) && Number(account.vipType) > 0;
	store?.set(STORAGE_KEY, account ? JSON.stringify({ premium }) : null);
	if (premium !== before) onChange();
};
/** Whether somebody is signed in whose account has Premium. */
const ytmHasPremium = () => premium;
//#endregion
//#region sources/ytm/client/ytmNormalize.ts
const named = (id, name) => ({
	id,
	name,
	...id ? {} : { ref: false }
});
const artistsOf = (artists) => (artists ?? []).filter((artist) => artist?.name).map((artist) => named(artist.id || "", artist.name));
const normalizeYtmSong = (raw) => {
	const item = raw ?? {};
	if (!item.id) throw ytmError("invalid-response", "YouTube Music song has no id");
	const albumId = item.album?.id || "";
	return {
		id: item.id,
		title: item.name || "",
		artists: artistsOf(item.artists),
		album: {
			...named(albumId, item.album?.name || ""),
			coverUrl: item.album?.coverUrl || ""
		},
		durationMs: Math.max(0, Number(item.durationMs) || 0),
		...item.setVideoId ? { row: { id: item.setVideoId } } : {},
		...item.video ? { video: true } : {}
	};
};
const normalizeYtmUser = (raw) => {
	const item = raw ?? {};
	return {
		id: String(item.id ?? ""),
		nickname: String(item.nickname ?? ""),
		avatarUrl: item.avatarUrl || "",
		...item.vipType === void 0 ? {} : { vipType: Number(item.vipType) || 0 }
	};
};
const normalizeYtmCollection = (raw, type = "playlist") => {
	const item = raw ?? {};
	if (!item.id) throw ytmError("invalid-response", "YouTube Music collection has no id");
	const publishedAt = item.publishedAt ?? (item.year ? Date.UTC(item.year, 0, 1) : void 0);
	const data = {
		...item.playlistId ? { playlistId: item.playlistId } : {},
		...item.mix ? {
			mix: true,
			...item.videoId ? { videoId: item.videoId } : {}
		} : {}
	};
	return {
		id: item.id,
		type: item.type || type,
		name: item.name || "",
		coverUrl: item.coverUrl || "",
		description: item.description || "",
		artists: artistsOf(item.artists),
		...item.trackCount === void 0 ? {} : { trackCount: item.trackCount },
		...publishedAt === void 0 ? {} : { publishedAt },
		...item.isLiked ? {
			isLiked: true,
			isOwned: true
		} : {},
		...!item.isLiked && typeof item.isOwned === "boolean" ? { isOwned: item.isOwned } : {},
		...Object.keys(data).length > 0 ? { data } : {}
	};
};
/** Whether a collection is a mix (a card of the explore page), read as a queue; `videoId` its first song. */
const ytmMixOf = (collection) => {
	if (collection?.data?.mix !== true) return null;
	const first = collection.data.videoId;
	return typeof first === "string" ? { videoId: first } : {};
};
const ytmSlicePage = (items, offset, limit) => {
	const slice = items.slice(offset, offset + limit);
	const nextOffset = offset + slice.length;
	return {
		items: slice,
		total: items.length,
		nextOffset,
		hasMore: nextOffset < items.length
	};
};
const FOLLOW_UP_ROWS = 100;
const WALK_IDLE_MS = 3e5;
const MAX_WALKS = 24;
const MAX_REQUESTS_PER_CALL = 400;
const createYtmPager = (now = Date.now) => {
	const walks = /* @__PURE__ */ new Map();
	return {
		async page(key, offset, limit, fetchPage) {
			let walk = walks.get(key);
			if (!walk || offset === 0 || !walk.done && now() - walk.touchedAt > WALK_IDLE_MS) {
				walk = {
					items: [],
					done: false,
					touchedAt: now(),
					queue: Promise.resolve()
				};
				walks.delete(key);
				walks.set(key, walk);
				while (walks.size > MAX_WALKS) walks.delete(walks.keys().next().value);
			}
			const current = walk;
			const wanted = offset + (offset === 0 ? 1 : Math.min(limit, FOLLOW_UP_ROWS));
			const turn = current.queue.catch(() => void 0).then(async () => {
				for (let requests = 0; !current.done && current.items.length < wanted && requests < MAX_REQUESTS_PER_CALL; requests++) {
					const page = await fetchPage(current.continuation);
					current.items.push(...page.items);
					current.done = !page.continuation || page.continuation === current.continuation;
					current.continuation = page.continuation;
					current.touchedAt = now();
				}
			});
			current.queue = turn;
			await turn;
			if (!current.done && current.items.length <= offset) throw ytmError("invalid-response", "YouTube Music list could not be read this far");
			const items = current.items.slice(offset, offset + limit);
			const nextOffset = offset + items.length;
			return {
				items,
				...current.done ? { total: current.items.length } : {},
				nextOffset,
				hasMore: !current.done || nextOffset < current.items.length
			};
		},
		clear() {
			walks.clear();
		}
	};
};
//#endregion
//#region sources/ytm/client/ytmCatalog.ts
const PAGE_TTL_MS = 3e5;
const MAX_CACHED_PAGES = 32;
const createPageCache = (load) => {
	const pages = /* @__PURE__ */ new Map();
	return {
		get(id, whateverItsAge = false) {
			const cached = pages.get(id);
			if (cached && (whateverItsAge || Date.now() - cached.at < PAGE_TTL_MS)) return cached.value;
			const value = load(id);
			pages.set(id, {
				at: Date.now(),
				value
			});
			value.catch(() => {
				if (pages.get(id)?.value === value) pages.delete(id);
			});
			while (pages.size > MAX_CACHED_PAGES) pages.delete(pages.keys().next().value);
			return value;
		},
		clear() {
			pages.clear();
		}
	};
};
const albumPages = createPageCache((id) => requestYtm("album", { id }));
const artistPages = createPageCache((id) => requestYtm("artist", { id }));
const songDetails = createPageCache((id) => requestYtm("song_detail", { id }));
const mixPages = createPageCache((key) => {
	const [id, videoId] = key.split(" ");
	return requestYtm("mix", videoId ? {
		id,
		videoId
	} : { id });
});
const trackPager = createYtmPager();
const clearYtmCatalogCache = () => {
	albumPages.clear();
	artistPages.clear();
	songDetails.clear();
	mixPages.clear();
	trackPager.clear();
};
const PUBLIC_PAGE = "public ";
const ytmPlaylistTracks = (id, limit, offset, asAccount = false) => trackPager.page(`playlist:${id}`, offset, limit, async (continuation) => {
	if (continuation === void 0 ? !asAccount && id !== "LM" : continuation.startsWith(PUBLIC_PAGE)) {
		const page = await requestYtm("public_playlist", {
			id,
			continuation: continuation?.slice(7)
		}).catch((error) => {
			if (continuation !== void 0) throw error;
			console.warn(`[Ytm] Playlist ${id} could not be read as a guest (${error instanceof Error ? error.message : String(error)}); it is read as the account`);
			return null;
		});
		if (page && (continuation !== void 0 || page.items.length > 0)) return {
			items: page.items.map(normalizeYtmSong),
			continuation: page.continuation ? `${PUBLIC_PAGE}${page.continuation}` : void 0
		};
	}
	const page = await requestYtm("playlist", {
		id,
		continuation
	});
	return {
		items: page.items.map(normalizeYtmSong),
		continuation: page.continuation
	};
});
const isCatalogAlbum = (id) => id.startsWith("MPRE");
const needsCatalogRefs = (song) => !song.album?.id || song.artists.some((artist) => !artist.id);
const isSavableYtmPlaylist = (collection) => collection.type === "playlist" && collection.id !== "LM" && collection.isOwned !== true && ytmMixOf(collection) === null;
const ytmAlbumSaveParams = async (id) => {
	if (!isCatalogAlbum(id)) return { id };
	const listId = (await albumPages.get(id)).collection.playlistId;
	if (!listId) throw ytmError("invalid-response", "YouTube Music album page names no list");
	return {
		id: listId,
		albumId: id
	};
};
const ytmCatalog = {
	canResolveSongCatalogRefs: () => true,
	async resolveSongCatalogRefs(song) {
		if (!needsCatalogRefs(song)) return song;
		const detail = await songDetails.get(song.id).catch(() => null);
		if (!detail) return song;
		const resolved = normalizeYtmSong(detail);
		const found = resolved.album;
		const album = found && (found.id || found.coverUrl) ? {
			...found,
			name: found.name || song.album?.name || "",
			coverUrl: found.coverUrl || song.album?.coverUrl || ""
		} : song.album;
		return {
			...song,
			artists: resolved.artists.length > 0 ? resolved.artists : song.artists,
			album,
			...album?.coverUrl ? { coverUrl: album.coverUrl } : {},
			durationMs: song.durationMs || resolved.durationMs
		};
	},
	async getPlaylistTracks(id, limit, offset, collection) {
		const mix = ytmMixOf(collection);
		if (!mix) return ytmPlaylistTracks(id, limit, offset, collection?.isOwned === true);
		const queue = await mixPages.get(mix.videoId ? `${id} ${mix.videoId}` : id, offset > 0);
		return ytmSlicePage(queue.items.map(normalizeYtmSong), offset, limit);
	},
	getPlaylistDetail: async (_id, collection) => collection ?? null,
	async getAlbumTracks(id, limit = 50, offset = 0) {
		if (!isCatalogAlbum(id)) return ytmPlaylistTracks(id, limit, offset);
		const album = await albumPages.get(id);
		return ytmSlicePage(album.items.map(normalizeYtmSong), offset, limit);
	},
	async getAlbumDetail(id, collection) {
		if (!isCatalogAlbum(id)) return collection ?? null;
		const album = await albumPages.get(id);
		return normalizeYtmCollection(album.collection, "album");
	},
	async getSubscriptionStatus(type, id, collection) {
		if (type !== "album" && !(collection && isSavableYtmPlaylist(collection))) return false;
		return (await requestYtm("list_saved", type === "album" ? await ytmAlbumSaveParams(id) : { id })).saved === true;
	},
	async getArtistDetail(id) {
		const artist = await artistPages.get(id);
		return {
			...normalizeYtmCollection(artist.collection, "artist"),
			albumCount: artist.albums.length
		};
	},
	async getArtistSongs(id, limit, offset) {
		const artist = await artistPages.get(id);
		return ytmSlicePage(artist.songs.map(normalizeYtmSong), offset, limit);
	},
	async getArtistAlbums(id, limit, offset) {
		const artist = await artistPages.get(id);
		return ytmSlicePage(artist.albums.map((album) => normalizeYtmCollection(album, "album")), offset, limit);
	}
};
//#endregion
//#region sources/ytm/client/ytmLibrary.ts
const LIKED_LIST$1 = "LM";
const LIKED_MAX_REQUESTS = 50;
const LIKED_PAGE_ROWS = 100;
const libraryPager = createYtmPager();
const clearYtmLibraryCache = () => libraryPager.clear();
const libraryPage = (operation, type, limit, offset) => libraryPager.page(operation, offset, limit, async (continuation) => {
	const page = await requestYtm(operation, { continuation });
	return {
		items: page.items.map((item) => normalizeYtmCollection(item, type)),
		continuation: page.continuation
	};
});
const OWNED_KEY = "ownedPlaylists";
const readOwned = (store, userId) => {
	try {
		const kept = JSON.parse(store?.get(OWNED_KEY) ?? "null");
		if (kept?.userId === userId && Array.isArray(kept.ids)) return new Set(kept.ids.filter((id) => typeof id === "string"));
	} catch {}
	return /* @__PURE__ */ new Set();
};
/** The account's lists; `store` keeps which playlists were found to be the account's own. */
const createYtmLibrary = (store) => ({
	async getUserPlaylists(userId, limit, offset) {
		const page = await libraryPage("user_playlists", "playlist", limit, offset);
		const owned = readOwned(store, userId);
		const found = page.items.filter((item) => item.isOwned === true && !owned.has(item.id));
		const lost = page.items.filter((item) => item.isOwned === false && owned.has(item.id));
		if (found.length > 0 || lost.length > 0) {
			found.forEach((item) => owned.add(item.id));
			lost.forEach((item) => owned.delete(item.id));
			store?.set(OWNED_KEY, JSON.stringify({
				userId,
				ids: [...owned].slice(-1e3)
			}));
		}
		if (!page.items.some((item) => item.isOwned === void 0)) return page;
		return {
			...page,
			items: page.items.map((item) => item.isOwned === void 0 && owned.has(item.id) ? {
				...item,
				isOwned: true
			} : item)
		};
	},
	async getLikedSongIds() {
		const ids = [];
		let continuation;
		for (let requests = 1; requests <= LIKED_MAX_REQUESTS; requests += 1) {
			const page = await requestYtm("playlist", {
				id: LIKED_LIST$1,
				continuation
			});
			ids.push(...page.items.map((song) => song.id));
			if (!page.continuation) {
				const whole = page.items.length < LIKED_PAGE_ROWS;
				console.log(`[Ytm] Liked songs: ${ids.length} read in ${requests} request(s)${whole ? "" : "; the last page was full and named no next one, so the list is not taken as whole"}`);
				return {
					ids,
					whole
				};
			}
			if (page.continuation === continuation) {
				console.warn(`[Ytm] The liked list gave the same page token twice: ${ids.length} songs were read in ${requests} request(s), the hearts of the others stay as they were`);
				return {
					ids,
					whole: false
				};
			}
			continuation = page.continuation;
		}
		console.warn(`[Ytm] The liked list goes on after ${LIKED_MAX_REQUESTS} requests: ${ids.length} songs were read, the hearts of the others stay as they were`);
		return {
			ids,
			whole: false
		};
	},
	async getLikedSongCount() {
		const count = (await requestYtm("playlist", { id: LIKED_LIST$1 })).trackCount ?? null;
		console.log(`[Ytm] Liked songs count: ${count === null ? "the page names none" : count}`);
		return count;
	},
	getUserAlbums: (_userId, limit, offset) => libraryPage("user_albums", "album", limit, offset)
});
/**
* A memory of what was used, kept for as long as the adapter that made it holds it (nothing is
* stored). It is kept by scope: a key the adapter chooses for the things that take turns with
* each other, the same key in every read (a shelf's id for its entries, a word for the songs
* asked with). The memory keeps the order of use itself: what is noted later was used later,
* within one read too, so that a list of any length is gone through evenly.
*/
const createHandedOut = () => {
	/** By scope, each key with its place in the order of use; a scope's keys stand in that order, the one used longest ago first. */
	const scopes = /* @__PURE__ */ new Map();
	let uses = 0;
	return {
		/** Whether `key` was used in `scope`, as far as the scope remembers. */
		has: (scope, key) => scopes.get(scope)?.has(key) ?? false,
		/**
		* `candidates` in the order to use them in: the ones never used in `scope` first, in the
		* order they came in, then the others, the one used longest ago first.
		*/
		inTurn(scope, candidates, keyOf) {
			const usedAt = scopes.get(scope);
			const placeOf = (candidate) => usedAt?.get(keyOf(candidate)) ?? -Infinity;
			return [...candidates].sort((left, right) => placeOf(left) === placeOf(right) ? 0 : placeOf(left) - placeOf(right));
		},
		/** Notes that `keys` were used in `scope`, now and in this order. */
		note(scope, keys) {
			const usedAt = scopes.get(scope) ?? /* @__PURE__ */ new Map();
			scopes.set(scope, usedAt);
			for (const key of keys) {
				usedAt.delete(key);
				usedAt.set(key, uses += 1);
			}
			for (const key of usedAt.keys()) {
				if (usedAt.size <= 5e3) break;
				usedAt.delete(key);
			}
		}
	};
};
/** A cursor of the read numbered `read`: the number, then what the adapter says in it. */
const stampCursor = (read, words) => `${read}:${words}`;
/** What a cursor says, where it is of the read numbered `read`; null for a cursor of another read. */
const cursorWords = (cursor, read) => {
	const at = cursor.indexOf(":");
	return at > 0 && Number(cursor.slice(0, at)) === read ? cursor.slice(at + 1) : null;
};
//#endregion
//#region sources/ytm/client/ytmRadio.ts
const ytmSeedOf = (song) => ({
	id: String(song.id),
	name: song.name
});
const LIKED_LIST = "LM";
let listened = [];
const noteYtmListened = (songs) => {
	listened = songs;
};
const ytmListenedSeeds = () => listened;
/** Puts `songs` among the ones `pool` may still ask with; a song is put there once. */
const addYtmSeeds = (pool, songs) => {
	for (const song of songs) {
		if (!song.name || pool.known.has(song.id)) continue;
		pool.known.add(song.id);
		pool.seeds.push(song);
	}
};
/** The first rows of the account's liked-music list, as songs to ask with. One request. */
const ytmLikedSeeds = async () => {
	return (await requestYtm("playlist", { id: LIKED_LIST })).items.map(ytmSeedOf);
};
/** The songs of the radio of the song `id`, as YouTube Music lists them (the song itself among them). One request. */
const ytmRadioSongs = async (id) => (await requestYtm("mix", {
	id: `RDAMVM${id}`,
	videoId: id
})).items;
//#endregion
//#region sources/ytm/client/ytmExplore.ts
const toItem = (item) => ({
	...item.kind === "song" ? {
		kind: "song",
		song: normalizeYtmSong(item.song)
	} : {
		kind: "collection",
		collection: normalizeYtmCollection(item.collection, item.collection.type),
		...item.collection.mix ? { isMix: true } : {}
	},
	...item.wideCoverUrl ? { wideCoverUrl: item.wideCoverUrl } : {}
});
const LISTENING_RECORD_HEADINGS = /* @__PURE__ */ new Set([
	"最近播放的音乐",
	"Recently played",
	"Diputar baru-baru ini",
	"再听一遍", "再听一次", "再聽一次", "最近播放", "最近播放的音樂",
	"Listen again",
	"老歌重温",
	"Forgotten favorites"
]);
let sectionsRead = 0;
let pagesRead = 0;
const stamped = (token) => stampCursor(pagesRead, token);
/** YouTube's token in a cursor of the page as it was last read; null for a cursor of a read before. */
const tokenOf = (cursor) => cursorWords(cursor, pagesRead);
let lastPageRead = Promise.resolve();
const afterTheLast = (read) => {
	const answer = lastPageRead.then(read, read);
	lastPageRead = answer.catch(() => void 0);
	return answer;
};
const forgetYtmMusicPage = () => { pagesRead++; radios=noRadios(); };
const RADIOS_A_PAGE = 3;
const MAX_RADIOS = 12;
const RADIO_BATCH = 12;
const RADIO = "radio ";
const RADIO_PAGE = "radios after ";
const noRadios = () => ({
	/** The songs a shelf may still be made of, the ones to ask with first at the front. */
	seeds: [],
	/** Every song that was put among them: a song is asked with once in a read. */
	known: /* @__PURE__ */ new Set(),
	/** How many were asked with. */
	asked: 0,
	/** What each shelf holds, by the song it was asked with. */
	songs: /* @__PURE__ */ new Map(),
	/** The songs on a shelf: a song is on one shelf in a read. */
	shown: /* @__PURE__ */ new Set(),
	/** A shelf made beside a page of YouTube's that could not be read: it comes with that page when it can. */
	waiting: []
});
let radios = noRadios();
const handedOut = createHandedOut();
const SEEDS = "seeds";
const addSeeds = (songs) => addYtmSeeds(radios, songs);
const hasRadiosLeft = () => radios.asked < MAX_RADIOS && radios.seeds.length > 0;
const radioCursor = (id, from) => stamped(`${RADIO}${id} ${from}`);
const radioPageCursor = () => stamped(`${RADIO_PAGE}${radios.asked}`);
/** A shelf of the songs like `seed`; null where they could not be read, or too few of them are on no other shelf. */
const radioShelf = async (seed) => {
	const own = radios;
	try {
		const listed = await ytmRadioSongs(seed.id);
		const songs = listed.filter((song) => song.id !== seed.id && !own.shown.has(song.id));
		if (songs.length < RADIO_BATCH) {
			console.log(`[Ytm] Explore radio of ${seed.id}: ${songs.length} of ${listed.length} songs on no other shelf, too few for a shelf`);
			return null;
		}
		songs.forEach((song) => own.shown.add(song.id));
		own.songs.set(seed.id, songs.map((song) => ({
			kind: "song",
			song: normalizeYtmSong(song)
		})));
		console.log(`[Ytm] Explore radio of ${seed.id}: a shelf of ${songs.length} songs (${listed.length} read)`);
		return {
			id: `plus-shelf-${++sectionsRead}`,
			title: similarTo(listed.find((song) => song.id === seed.id)?.name || seed.name),
			items: own.songs.get(seed.id).slice(0, RADIO_BATCH),
			...songs.length > RADIO_BATCH ? { moreCursor: radioCursor(seed.id, RADIO_BATCH) } : {},
			changesWithRead: true
		};
	} catch (error) {
		console.warn(`[Ytm] Explore radio of ${seed.id} could not be read (${error instanceof Error ? error.message : String(error)}); the page goes on without it`);
		return null;
	}
};
const radioShelves = async (count) => {
	const seeds = handedOut.inTurn(SEEDS, radios.seeds, (seed) => seed.id).slice(0, Math.min(count, MAX_RADIOS - radios.asked));
	radios.seeds = radios.seeds.filter((seed) => !seeds.includes(seed));
	handedOut.note(SEEDS, seeds.map((seed) => seed.id));
	radios.asked += seeds.length;
	return (await Promise.all(seeds.map(radioShelf))).filter((shelf) => shelf !== null);
};
const songsOf = (sections) => sections.flatMap((section) => section.items).flatMap((item) => item.kind === "song" ? [{
	id: item.song.id,
	name: item.song.name
}] : []);
const askFirstPage = (listened) => {
	pagesRead += 1;
	radios = noRadios();
	addSeeds(listened);
	const asked = afterTheLast(() => requestYtm("explore", {}));
	return asked;
};
let similarTo = (name) => name;
/** Connects the heading of the shelves made here. */
const connectYtmExplore = (heading) => {
	similarTo = heading;
};
const ytmExplore = {
	async getFeed(cursor, listened = []) {
		if (!cursor) noteYtmListened(listened.map((song) => ({
			id: song.id,
			name: song.title
		})));
		const start = cursor ? null : askFirstPage(ytmListenedSeeds());
		const read = pagesRead;
		const token = cursor ? tokenOf(cursor) : void 0;
		if (token === null) {
			console.log("[Ytm] Explore page: further shelves asked for with a token of a read before; none given");
			return { sections: [] };
		}
		if (token?.startsWith(RADIO_PAGE)) {
			const shelves = await radioShelves(RADIOS_A_PAGE);
			if (read !== pagesRead) return { sections: [] };
			console.log(`[Ytm] Explore page (shelves made here): ${shelves.length} shelves; ${radios.asked} of ${MAX_RADIOS} songs asked with, ${radios.seeds.length} more to ask with`);
			return {
				sections: shelves,
				...hasRadiosLeft() ? { nextCursor: radioPageCursor() } : {}
			};
		}
		const own = radios;
		const asked = start ?? requestYtm("explore", { continuation: token });
		const beside = token && own.waiting.length === 0 ? radioShelves(1) : Promise.resolve([]);
		const page = await asked.catch((error) => {
			beside.then((made) => own.waiting.push(...made));
			throw error;
		});
		const shelves = [...own.waiting.splice(0), ...await beside];
		const stands = read === pagesRead;
		if (!stands && cursor) return { sections: [] };
		const isOwnListening = (section) => LISTENING_RECORD_HEADINGS.has(section.title);
		const sections = page.sections.filter((section) => !isOwnListening(section)).map((section) => ({
			id: `plus-shelf-${++sectionsRead}`,
			title: section.title,
			items: section.items.map(toItem)
		}));
		if (stands) addSeeds([...songsOf(page.sections.filter(isOwnListening)), ...songsOf(page.sections.filter((section) => !isOwnListening(section)))]);
		console.log(`[Ytm] Explore page${cursor ? " (further shelves)" : ""}: ${sections.length} shelves, ${sections.reduce((sum, section) => sum + section.items.length, 0)} entries`);
		const nextCursor = !stands ? void 0 : page.continuation ? stamped(page.continuation) : hasRadiosLeft() ? radioPageCursor() : void 0;
		return {
			sections: [...sections, ...shelves],
			...nextCursor ? { nextCursor } : {}
		};
	},
	async getSectionItems(cursor) {
		const token = tokenOf(cursor);
		if (token === null || !token.startsWith(RADIO)) {
			console.log("[Ytm] Explore shelf: further entries asked for with a token of a read before, or of no shelf made here; none given");
			return { items: [] };
		}
		const [, id, place] = token.split(" ");
		const songs = radios.songs.get(id) ?? [];
		const end = Number(place) + RADIO_BATCH;
		console.log(`[Ytm] Explore radio of ${id}: ${songs.slice(Number(place), end).length} further songs from place ${place}, ${Math.max(0, songs.length - end)} after them`);
		return {
			items: songs.slice(Number(place), end),
			...end < songs.length ? { moreCursor: radioCursor(id, end) } : {}
		};
	},
	async songsShownAs(songs) {
		const ids = [...new Set(songs.map((song) => song.id))];
		if (ids.length === 0) return {};
		const { songs: found } = await requestYtm("song_versions", { ids: ids.join(",") });
		return Object.fromEntries(Object.entries(found).map(([id, song]) => [id, song && normalizeYtmSong(song)]));
	}
};
//#endregion
//#region sources/ytm/client/ytmMutations.ts
const SONGS_PER_REQUEST = 100;
const songId = (song) => typeof song === "object" ? song.id : song;
const isOwnPlaylist = (playlist) => playlist.type === "playlist" && playlist.isOwned === true && playlist.isLiked !== true;
const ytmMutations = {
	canAddToPlaylist: isOwnPlaylist,
	canSubscribe: (collection) => collection.type === "album" || isSavableYtmPlaylist(collection),
	async likeSong(song, liked) {
		await requestYtm("song_like", {
			id: songId(song),
			liked: String(liked)
		});
	},
	async subscribeAlbum(id, subscribed) {
		await requestYtm("list_save", {
			...await ytmAlbumSaveParams(String(id)),
			saved: String(subscribed)
		});
	},
	async subscribePlaylist(playlist, subscribed) {
		await requestYtm("list_save", {
			id: String(typeof playlist === "object" ? playlist.id : playlist),
			saved: String(subscribed)
		});
	},
	async updatePlaylistTracks(operation, playlist, tracks) {
		if (typeof playlist === "object" && !isOwnPlaylist(playlist)) throw ytmError("unsupported", "Playlist is not one of the account's own YouTube Music playlists");
		const id = String(typeof playlist === "object" ? playlist.id : playlist);
		const ids = tracks.map(songId);
		const rows = tracks.map((track) => typeof track === "object" && track.row?.id || "");
		const named = operation === "del" && rows.some(Boolean);
		for (let start = 0; start < ids.length; start += SONGS_PER_REQUEST) await requestYtm("playlist_edit", {
			id,
			action: operation === "add" ? "add" : "remove",
			videoIds: ids.slice(start, start + SONGS_PER_REQUEST).join(","),
			...named ? { setVideoIds: rows.slice(start, start + SONGS_PER_REQUEST).join(",") } : {}
		});
	}
};
/** The code and sentence of an error made with folium.sources.error (ytmTransport.ts); nothing for any other. */
const ytmCodeOf = (error) => {
	if (!(error instanceof Error)) return null;
	const { code } = error;
	return typeof code === "string" ? {
		code,
		message: error.message
	} : null;
};
const describeYtmFailure = (_operation, error) => {
	const failed = ytmCodeOf(error);
	if (!failed) return null;
	if (failed.code === "network" && failed.message === "YouTube Music asked to wait before trying again") return {
		case: "retry-later",
		httpStatus: 429
	};
	const word = failed.code === "not-playable" ? /\(([A-Z_]{2,40})\)$/.exec(failed.message)?.[1] : void 0;
	if (word === "LOGIN_REQUIRED") return {
		case: "sign-in-needed",
		code: word
	};
	return word ? { code: word } : null;
};
//#endregion
//#region sources/ytm/client/ytmRecommendations.ts
const FM_BATCH = 2;
const FM_RADIOS_A_CALL = 3;
const newFm = () => ({
	/** The songs a radio may still be asked with. */
	seeds: [],
	/** Every song that was put among them: a song is asked with once. */
	known: /* @__PURE__ */ new Set(),
	/** Whether the account's liked songs were put among them. */
	hasLiked: false,
	/** The radio being handed out: the song it was asked with, and what is left of it. */
	radio: null,
	/** Every song handed out or trashed, with the song its radio was asked with ('' for a song no radio here gave). */
	gone: /* @__PURE__ */ new Map(),
	/** Calls take turns, so that two of them do not hand out the same songs. */
	queue: Promise.resolve()
});
let fm = newFm();
/** Forgets the FM, the songs played here and the music page read: for when the account signs out, or a sign-in begins. */
const resetYtmRecommendations = () => {
	fm = newFm();
	noteYtmListened([]);
	forgetYtmMusicPage();
};
const wordsOf = (error) => error instanceof Error ? error.message : String(error);
const isOffline = (error) => ytmCodeOf(error)?.code === "network";
const gatherSeeds = async (session) => {
	addYtmSeeds(session, ytmListenedSeeds());
	const hasSongsLeft = session.seeds.length > 0 || Boolean(session.radio?.songs.length);
	if (session.hasLiked && hasSongsLeft) return;
	try {
		const liked = await ytmLikedSeeds();
		addYtmSeeds(session, liked);
		session.hasLiked = true;
		console.log(`[Ytm] Personal FM: ${liked.length} rows of the liked-music list read to ask with; ${session.seeds.length} songs to ask with`);
	} catch (error) {
		if (isOffline(error) && !hasSongsLeft) throw error;
		console.warn(`[Ytm] Personal FM: the liked-music list could not be read (${wordsOf(error)}); it goes on with the ${session.seeds.length} songs played here`);
	}
};
/** The next songs of the FM: what is left of the radio being handed out, then the radio of another song. None once there is no song left to ask with. */
const nextFmSongs = async (session) => {
	await gatherSeeds(session);
	const songs = [];
	let asked = 0;
	while (songs.length < FM_BATCH) {
		const radio = session.radio;
		if (radio && radio.songs.length > 0) {
			const song = radio.songs.shift();
			const id = String(song.id);
			if (id === radio.seed.id || session.gone.has(id)) continue;
			session.gone.set(id, radio.seed.id);
			songs.push(song);
			continue;
		}
		if (session.seeds.length === 0 || asked >= FM_RADIOS_A_CALL) break;
		asked += 1;
		const [seed] = session.seeds.splice(Math.floor(Math.random() * session.seeds.length), 1);
		try {
			const found = (await ytmRadioSongs(seed.id)).map(normalizeYtmSong);
			session.radio = {
				seed,
				songs: found
			};
			console.log(`[Ytm] Personal FM: the radio of ${seed.id}, ${found.length} songs; ${session.seeds.length} more songs to ask with`);
		} catch (error) {
			if (isOffline(error)) session.seeds.push(seed);
			console.warn(`[Ytm] Personal FM: the radio of ${seed.id} could not be read (${wordsOf(error)})`);
			if (isOffline(error) && songs.length === 0) throw error;
			if (isOffline(error)) break;
		}
	}
	console.log(`[Ytm] Personal FM: ${songs.length} songs handed out, ${session.gone.size} handed out or trashed in this run; ${session.seeds.length} songs left to ask with`);
	return songs;
};
const ytmRecommendations = {
	getPersonalFm() {
		const session = fm;
		const turn = session.queue.catch(() => void 0).then(() => nextFmSongs(session));
		session.queue = turn;
		return turn;
	},
	async dislikeSong(id) {
		const session = fm;
		const song = String(id);
		const seed = session.gone.get(song) ?? "";
		session.gone.set(song, seed);
		const left = session.radio?.seed.id === seed ? session.radio.songs.length : null;
		if (left !== null) session.radio = null;
		console.log(`[Ytm] Personal FM: ${song} was trashed and is not handed out again in this run${left === null ? "" : `; the ${left} songs left of the radio it came from were dropped`}`);
		return {};
	},
	async getRecommendedCollections(limit) {
        const page = await requestYtm('explore', { surface: 'recommendations' });
        if (!page.items.length) throw ytmError('unavailable', 'No YouTube Music home collections were returned');
        // Stock 0.8.4 routes recommendation cards as playlists. Keep albums in explore@1.
        return page.items.filter(item => item.type === "playlist").slice(0, limit).map(item => {
            const collection = normalizeYtmCollection(item, item.type);
            const title = item.description || 'YouTube Music';
            const label = item.mix ? '个性化合辑' : '';
            return { ...collection, description: label && !title.includes(label) ? label + ' · ' + title : title };
        });
    },
};
//#endregion
//#region sources/ytm/client/ytmLoginFailure.ts
const CASE_OF = /* @__PURE__ */ new Map([
	["no-browser", "no-browser"],
	["folder-in-use", "browser-still-open"],
	["exited", "browser-closed-early"],
	["not-started", "browser-unread"],
	["timeout", "browser-unread"],
	["protocol", "browser-unread"],
	["not-taken", "refused"],
	["no-answer", "no-answer"],
	["account-missing", "account-not-read"]
]);
const ytmLoginFailure = (code, reason, message) => {
	const mainCode = typeof reason === "string" && reason ? reason : void 0;
	if (!mainCode && code === "network" && message === "YouTube Music asked to wait before trying again") return {
		case: "retry-later",
		httpStatus: 429
	};
	const named = mainCode && CASE_OF.get(mainCode) || (code === "network" ? "unreachable" : void 0);
	return mainCode || named ? {
		...mainCode ? { mainCode } : {},
		...named ? { case: named } : {}
	} : void 0;
};
const describeYtmLoginFailure = (_step, error) => {
	const failed = ytmCodeOf(error);
	return failed && ytmLoginFailure(failed.code, ytmReasonOf(error), failed.message) || null;
};
//#endregion
//#region sources/ytm/client/ytmProvider.ts
const WEB_LOGIN_TTL_MS = 72e4;
const NON_LATIN_LETTER = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u;
const TIMED_LINE = /^[^\S\r\n]*(?:\[\d{1,4}:\d{1,2}(?:[.:]\d{1,3})?\])+[^\S\r\n]*\S/gm;
/** The source of the manifest's `sources[0]` (id `ytm`). */
const createYtmSource = (env) => {
	const searchPager = createYtmPager();
	const sessionSearchPager = createYtmPager();
	const collectionSearchPager = createYtmPager();
	const searchYtmCollections = (kind, query, limit, offset) => {
		const text = query.trim();
		if (!text) return Promise.resolve({
			items: [],
			total: 0,
			nextOffset: offset,
			hasMore: false
		});
		return collectionSearchPager.page(`${kind}:${text}`, offset, limit, async (continuation) => {
			const page = await requestYtm(kind === "album" ? "search_albums" : "search_playlists", continuation ? { continuation } : { query: text });
			return {
				items: page.items.map((item) => normalizeYtmCollection(item, kind)),
				continuation: page.continuation
			};
		});
	};
	let activeLogin = null;
	let loginStarts = 0;
	const forgetPages = () => {
		searchPager.clear();
		sessionSearchPager.clear();
		collectionSearchPager.clear();
		clearYtmCatalogCache();
		clearYtmLibraryCache();
		forgetYtmMusicPage();
	};
	let pageLanguage = env.translate("pageLanguage");
	const checkLanguage = () => {
		const now = env.translate("pageLanguage");
		if (now === pageLanguage) return;
		pageLanguage = now;
		console.log("[Ytm] The app's language changed: the pages read in the previous one are forgotten");
		forgetPages();
	};
	const following = (members) => {
		const wrapped = {};
		for (const [name, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(members))) {
			const value = descriptor.value;
			if (typeof value === "function") {
				const method = value;
				Object.defineProperty(wrapped, name, {
					...descriptor,
					value: (...args) => {
						checkLanguage();
						return method.apply(members, args);
					}
				});
			} else Object.defineProperty(wrapped, name, descriptor);
		}
		return wrapped;
	};
	connectYtmExplore((name) => env.text("exploreSimilar", { name }));
	return {
		id: "plus",
		displayName: "YouTube Music Plus",
		shortName: env.text("name.short"),
		mark: {
			letter: "Y",
			color: "#e11d48"
		},
		describeFailure: describeYtmFailure,
		capabilities: {
			"search@1": following({
				access: "account",
				async searchSongs(query, limit, offset, context) {
					const text = query.trim();
					if (!text) return {
						items: [],
						total: 0,
						nextOffset: offset,
						hasMore: false
					};
					const session = context?.session;
					const pager = session === void 0 ? searchPager : sessionSearchPager;
					const key = session === void 0 ? `search:${text}` : `search:${session}\n${text}`;
					return pager.page(key, offset, limit, async (continuation) => {
						const page = await requestYtm("search_songs", continuation ? { continuation } : { query: text });
						return {
							items: page.items.map(normalizeYtmSong),
							continuation: page.continuation
						};
					});
				},
				searchAlbums: (query, limit, offset) => searchYtmCollections("album", query, limit, offset),
				searchPlaylists: (query, limit, offset) => searchYtmCollections("playlist", query, limit, offset)
			}),
			"songs@1": following({
				async getSong(id) {
					const detail = await requestYtm("song_detail", { id });
					return detail ? normalizeYtmSong(detail) : null;
				},
				async getPlayedSong(song) {
					const { song: played } = await requestYtm("played_as", { id: song.id });
					return played && normalizeYtmSong(played);
				}
			}),
			"playback.audio@1": following({
				get audioQualityLevels() {
					return ytmHasPremium() ? [
						"standard",
						"high",
						"ultra"
					] : ["standard", "high"];
				},
				async getAudioSource(song, quality) {
					const startedAt = Date.now();
					const audio = await requestYtm("audio", {
						id: song.id,
						quality
					});
					const served = audio.level ?? quality;
					const format = audio.itag ? ` (itag ${audio.itag}, ${Math.round((audio.bitrate ?? 0) / 1e3)} kbit/s)` : "";
					console.log(`[Ytm] Audio for "${song.title}" (${song.id}) at ${quality}${served === quality ? "" : ` (served at ${served})`} is ready by the ${audio.route} route${format} after ${Date.now() - startedAt}ms`);
					const replayGain = typeof audio.loudnessDb === "number" && Number.isFinite(audio.loudnessDb) ? { trackGain: Math.min(0, -audio.loudnessDb) } : void 0;
					return {
						url: audio.url,
						quality: served,
						...replayGain ? { replayGain } : {}
					};
				}
			}),
			"lyrics@1": following({
				async getLyrics(song) {
					const data = await requestYtm("lyrics", { id: song.id }).catch(() => null);
					const timed = data?.mainText ? data.mainText.match(TIMED_LINE)?.length ?? 0 : 0;
					console.log(`[Ytm] Own lyrics for ${song.id}: ${timed ? `${timed} timed lines` : "none"}`);
					return data && timed ? { main: {
						format: "lrc",
						text: data.mainText
					} } : null;
				},
				async getAlternateArtistName(song) {
					const english = song.artists.some((artist) => NON_LATIN_LETTER.test(artist.name));
					const other = (await requestYtm(english ? "song_detail_en" : "song_detail_zh", { id: song.id }).catch(() => null))?.artists.map((artist) => artist.name).join(", ") || null;
					const letters = (names) => names.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
					const same = other !== null && letters(other) === letters(song.artists.map((artist) => artist.name).join(", "));
					console.log(`[Ytm] ${english ? "English" : "Chinese"}-page artist of ${song.id}: ${other ?? "none"}${same ? " (the same)" : ""}`);
					return same ? null : other;
				}
			}),
			"auth@1": following({
				getLoginTexts: () => ({
					title: env.text("login.title"),
					note: env.text(env.isMac ? "login.noteMac" : "login.note"),
					caseNotes: {
						"browser-unfinished": env.text("login.unfinished"),
						"no-browser": env.text("login.noBrowser")
					}
				}),
				async getLoginStatus() {
					const user = await requestYtm("login_status");
					noteYtmAccount(user);
					return user ? normalizeYtmUser(user) : null;
				},
				signInRanOut() {
					noteYtmAccount(null);
				},
				async logout() {
					activeLogin = null;
					noteYtmAccount(null);
					forgetPages();
					resetYtmRecommendations();
					await requestYtm("logout");
					noteYtmAccount(null);
				},
				async startLogin() {
					resetYtmRecommendations();
					const ticket = ++loginStarts;
					await requestYtm("web_login_start");
					console.log("[Ytm] Sign-in begun in the browser");
					const key = `web-${ticket}`;
					if (ticket === loginStarts) activeLogin = key;
					return key;
				},
				describeLoginFailure: describeYtmLoginFailure,
				async openLoginPage() {
					await requestYtm("web_login_open");
				},
				opensLoginPageItself: () => true,
				async checkLogin(key) {
					if (activeLogin !== key) return { state: "expired" };
					const answer = await requestYtm("web_login_check");
					if (answer.state === "error") {
						const failure = ytmLoginFailure(answer.code, answer.reason, answer.message);
						return {
							state: "error",
							message: answer.message,
							...failure ? { failure } : {}
						};
					}
					if (answer.state === "confirmed") {
						noteYtmAccount(answer.account);
						resetYtmRecommendations();
					}
					return { state: answer.state };
				},
				async cancelLogin(key) {
					if (activeLogin !== key) return;
					activeLogin = null;
					await requestYtm("web_login_cancel");
				},
				getLoginTtlMs: () => WEB_LOGIN_TTL_MS
			}),
			"catalog@1": following(ytmCatalog),
			"library@1": following(createYtmLibrary(env.store)),
			"recommendations@1": following(ytmRecommendations),
			"explore@1": following(ytmExplore),
			"mutations@1": ytmMutations
		}
	};
};
//#endregion
//#region sources/ytm/client/index.ts
/** client 入口。 */
function activate(folium) {
	connectYtmTransport({
		call: (name, ...args) => folium.rpc.call(name, ...args),
		error: (code, message, details) => folium.sources.error(code, message, details)
	});
	let store = null;
	try {
		store = folium.sources.pageStore("plus");
	} catch {}
	let handle = null;
	if (store) connectYtmAccount(store, () => handle?.changed());
	handle = folium.sources.register(createYtmSource({
		text: (key, params) => folium.i18n.key(key, params),
		translate: (key) => folium.i18n.text(key),
		store,
		isMac: typeof navigator !== "undefined" && /mac/i.test(navigator.userAgent)
	}));
}
//#endregion
export { activate as default };
