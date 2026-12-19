// Replay the actual Windows release's provider against synthetic public shapes, never a browser profile.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const read=p=>readFileSync(p,'utf8'), require=createRequire(import.meta.url);
const dir=resolve(import.meta.dirname,'..');
const main=read(join(dir,'index.cjs')), client=await import(pathToFileURL(join(dir,'client.mjs')));
const {readWebShelves,homeRecommendations,createWebExplore}=Function('require', main.split('var import_ytmApiBridge')[0]+';return require_webExplore();')(require);
const pick=(src,start,end)=>{let i=src.indexOf(start),j=src.indexOf(end,i);assert(i>=0&&j>i,start);return src.slice(i,j)};
const sup='RDTMAK5uy_kset8DisdE7LSD4TNjEVvrKRTmG7a56sY';
const title=text=>({runs:[{text}]});
const picture={musicThumbnailRenderer:{thumbnail:{thumbnails:[{url:'https://lh3.googleusercontent.com/test=w200-h200',height:200,width:200}]}}};
const card=(name,endpoint)=>({musicTwoRowItemRenderer:{title:title(name),thumbnailRenderer:picture,navigationEndpoint:endpoint}});
const group=(name,...contents)=>({musicCarouselShelfRenderer:{header:{musicCarouselShelfBasicHeaderRenderer:{title:title(name)}},contents}});
const page=(contents,cursor,more=false)=>{const list={contents,continuations:cursor?[{nextContinuationData:{continuation:cursor}}]:[]};return more?{continuationContents:{sectionListContinuation:list}}:{contents:{singleColumnBrowseResultsRenderer:{tabs:[{tabRenderer:{content:{sectionListRenderer:list}}}]}}}};
const song=card('test track',{watchEndpoint:{videoId:'abcdefghijk'}}), playlist=card('Playlist',{browseEndpoint:{browseId:'VLPL123'}}), album=card('Album',{browseEndpoint:{browseId:'MPRE123'}}), mix=card('我的超级合辑',{browseEndpoint:{browseId:'VL'+sup}});
const home=page([group('歌曲合辑',song)],'next1'), second=page([group('来自社区',playlist),group('为你推荐专辑',album),group('个性化合辑',mix,mix)],null,true);
const walk=(fn)=>homeRecommendations(fn,()=>{},Date.now,e=>e.message==='signed out');
const go=()=>walk(async b=>b.browseId==='FEmusic_home'?home:second);
test('song-only first page followed by community, album and personalized mixes',async()=>{
 const {items}=await go();
 assert.deepEqual(items.map(t=>t.id),[sup,'PL123','MPRE123']);assert(items[0].mix);assert.equal(items[2].type,'album');assert.equal(items[1].description,'来自社区');assert(items.every(x=>x.coverUrl));
});
test('two column selected tab, overlay-only mix, alternate continuation and unsupported item',()=>{
 const item=card('私享合辑');item.musicTwoRowItemRenderer.thumbnailOverlay={musicItemThumbnailOverlayRenderer:{content:{musicPlayButtonRenderer:{playNavigationEndpoint:{watchPlaylistEndpoint:{playlistId:sup}}}}}};
 const result=readWebShelves({contents:{twoColumnBrowseResultsRenderer:{tabs:[{}, {tabRenderer:{selected:true,content:{sectionListRenderer:{contents:[{gridRenderer:{items:[item,card('Podcast',{browseEndpoint:{browseId:'MPSP1'}})]}},{continuationItemRenderer:{continuationEndpoint:{continuationCommand:{token:'abc'}}}}]}}}}]}}});
 assert.equal(result.sections[0].items.length,1);assert.equal(result.sections[0].items[0].collection.id,sup);assert.equal(result.continuation,'abc');
});
test('watches carrying an RD mix plus a seed and separate songs',()=>{
 const r=readWebShelves(page([group('mix',card('test',{watchEndpoint:{videoId:'12345678901',playlistId:sup}}),song)]));
 const [a,b]=r.sections[0].items;assert(a.collection.mix);assert.equal(a.collection.videoId,'12345678901');assert.equal(b.kind,'song');
});
test('repeat cursor terminates and recommendation walk does not consume Explore',async()=>{
 let n=0;
 const explore=createWebExplore({browse:async b=>b.continuation?second:home,log:()=>{}});
 const e=await explore.page();
 await walk(async b=>{n++;return page([group('mix',mix)],'cycle',!!b.continuation)});
 assert.equal(n,2);assert.equal((await explore.page(e.continuation)).sections.length,3)
});
test('auth refusal is propagated, later non-auth error retains available cards',async()=>{
 const bad=async b=>{if(b.continuation)throw Error('signed out');return page([group('mix',mix)],'again')};
 await assert.rejects(walk(bad),/signed out/);
 assert.equal((await walk(async b=>{if(b.continuation) throw Error('unavailable');return bad(b)})).items[0].id,sup);
});
test('no fake Supermix when neither home nor account library supplies it',async()=>{
 const r=await walk(async b=>b.browseId==='FEmusic_home'?page([group('albums',album)]):{});
 assert.deepEqual(r.items.map(c=>c.id),['MPRE123'])
});
test('song album fallback uses only linked album metadata and cannot create a saved album',async()=>{
 const cell=text=>({musicResponsiveListItemFlexColumnRenderer:{text}});
 const track={musicResponsiveListItemRenderer:{thumbnail:picture,flexColumns:[
  cell({runs:[{text:'Track',navigationEndpoint:{watchEndpoint:{videoId:'abcdefghijk'}}}]}),
  cell({runs:[{text:'Linked album',navigationEndpoint:{browseEndpoint:{browseId:'MPRE456',browseEndpointContextSupportedConfigs:{browseEndpointContextMusicConfig:{pageType:'MUSIC_PAGE_TYPE_ALBUM'}}}}}]})
 ]}};
 const {items}=await walk(async b=>b.browseId==='FEmusic_home'?page([group('From songs',song,track,track)]):{});
 assert.deepEqual(items.map(t=>[t.id,t.name,t.fromSong]),[['MPRE456','Linked album',true]]);
});
test('bounded continuation walk and round robin across shelves',async()=>{
 let count=0;
 const {items}=await walk(async b=>{count++;return page([group('playlists',playlist,card('More',{browseEndpoint:{browseId:'VLPL444'}})),group('albums',album),group('mix',mix)],'another'+count,!!b.continuation)});
 assert.equal(count,7);assert.deepEqual(items.map(i=>i.id),[sup,'PL123','MPRE123','PL444']);
});
test('empty account home should be retryable in the renderer',async()=>{
 let def,n=0;
 client.default({rpc:{call:async()=>({ok:true,data:n++?await go():{items:[]}})},sources:{register:d=>{def=d},error:(code,m)=>Object.assign(Error(m),{code})},i18n:{key:k=>k,text:k=>k}});
 const rec=def.capabilities['recommendations@1'];
 await assert.rejects(rec.getRecommendedCollections(35),e=>e.code==='unavailable');
 assert.equal((await rec.getRecommendedCollections(1))[0].id,sup);
});
test('Supermix lookup checks for actual title and tracks',async()=>{
 const row={musicResponsiveListItemRenderer:{playlistItemData:{videoId:'abcdefghijk'},thumbnail:picture}};
 const b=await walk(async p=>p.browseId==='VL'+sup?page([{musicResponsiveHeaderRenderer:{title:title('我的超级合辑')}},{musicPlaylistShelfRenderer:{contents:[row]}}]):page([]));
 assert.equal(b.items[0].id,sup);assert(b.items[0].coverUrl);
});
test('actual renderer RPC dispatch, album details, playlist and mix routing; library stays empty',async()=>{
 let def; const calls=[];const request=async(_,op,p)=>{
 calls.push(op);if(op==='explore')return {ok:true,data:p.surface?await go():readWebShelves(page([group('Listen again',song),group('再听一次',song),group('Albums',album)]))};
 if(op==='user_albums')return {ok:true,data:{items:[]}};
 if(['album','mix','public_playlist'].includes(op))return {ok:true,data:{items:[{id:'abcdefghijk',name:'test',artists:[]}]}};
 throw Error(op)};
 client.default({rpc:{call:request},sources:{register:d=>{def=d},error:(code,m)=>Object.assign(Error(m),{code})},i18n:{key:k=>k,text:k=>k}});
 const rec=def.capabilities['recommendations@1'],cat=def.capabilities['catalog@1'];
 assert.equal(def.id,'plus');
 const [m,p,...extra]=await rec.getRecommendedCollections(35);
 assert.deepEqual(extra,[]);
 const result=await def.capabilities['explore@1'].getFeed();
 assert.deepEqual(result.sections.map(s=>s.title),['Albums']);
 const a=result.sections[0].items[0].collection;
 assert(m.data.mix);assert.equal(a.type,'album');assert.equal(a.id,'MPRE123');
 assert.equal((await cat.getPlaylistTracks(m.id,5,0,m)).items[0].id,'abcdefghijk');
 await cat.getPlaylistTracks(p.id,5,0,p);await cat.getAlbumTracks(a.id,5,0);
 assert.equal((await def.capabilities['library@1'].getUserAlbums('user',50,0)).items.length,0);
 assert.deepEqual(calls,['explore','explore','mix','public_playlist','album','user_albums']);

});
test('queue uses account, refuses guest fallback on expired session, FM still public',async()=>{
 const code=pick(main,'const { Parser, YTNodes } = await library();\n      const body = { playlistId: id,','const rows = await pairedRows(songs);');
 const run=Function('env','return (async()=>{const {params,id,library,withWeb,askWeb,guestSession,catalog,isSignedOut}=env;'+code+';return songs})()');
 let calls=[];const parse=()=>({contents_memo:{getType:()=>['item']}});
 const env={params:{},id:sup,library:async()=>({Parser:{parseResponse:parse},YTNodes:{}}),withWeb:fn=>fn({}),askWeb:async()=>calls.push('signed in'),guestSession:{get:async()=>({actions:{execute:async()=>{calls.push('guest');return parse()}}})},catalog:{songFromQueueItem:x=>x},isSignedOut:()=>true};
 assert.deepEqual(await run(env),['item']);assert.deepEqual(calls,['signed in']);
 await assert.rejects(run({...env,askWeb:async()=>{throw Error('signed out')}}),/signed out/);
 await run({...env,id:'RDAMVMabcdefghijk'});assert.deepEqual(calls,['signed in','guest'])
});

