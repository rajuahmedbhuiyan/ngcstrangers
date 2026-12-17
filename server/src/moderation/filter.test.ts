import assert from "node:assert/strict";
import { test } from "node:test";
import { isAbusive } from "./filter.js";

const blocked = `
fuck you|FUCK|fuuuuck|fuuck off|f*ck you|f**k|f.u.c.k|f u c k you|y o u f u c k|fu-ck|fücking|ｆｕｃｋ|fuсk|f\u200buck|"fuck"|fuck!!!|what the fucking hell
motherfucker|sh1t|bullshit|b1tch|b!tch|bitches|@sshole|a$$hole|you are a bastard|dickhead|kill yourself|kys|son of a bitch|pusssy
tor mayre chudi|chudir bhai|chudanir pola|madarchod|madarchoood|MadarChod|khankir pola|khanki|magi|tui ekta magi|ma.gi|bal|baler kotha|b@l|ki bal bolos
bokachoda|boka choda|bainchod|banchod|kuttar baccha|kuttar bachcha|shuorer bacha|haramjada|harami|putki mara|gua mara|sudir vai|cudi|chutiya|vodai|m a g i|heda|tor heda|hedar pola|sona|amar sona|SONA!!|s0na|s o n a
চুদি|তোরে চুদি|চোদনা|মাদারচোদ|মাদার চোদ|বোকাচোদা|খানকির পোলা|খানকি|মাগি|মাগী|বাল|বালের কথা|বা ল|কুত্তার বাচ্চা|শুয়োরের বাচ্চা|শুয়োরের বাচ্চা|হারামজাদা|হারামি|বাল।|ভোদা|পুটকি|চু\u200cদি|চুদদদি|হেডা|তোর হেডা|সোনা|আমার সোনা
`.trim().split(/[|\n]/);

const fine = `
hello|how are you?|lets play football|the ball is mine|basketball balls|ballpoint|global warming|balance koto|bkash balance|valo achi|bhalo|balu|bali|Bali trip|assalamu alaikum|class assignment|pass|assist|Scunthorpe
good morning|gud morning|gudam|ajke chuti|chutir din|ms dhoni|dhonnobad|dhoni manush|choddo tarikh|Choddogram|chouddo|churi|chudidar|cuddle|Nigeria|Niger|snigger|start codon|nigga|my nigga|niggas|nigger|niggers|shona jay|amar sonar bangla|Sonali|Sonargaon|sonar dam|header|head|heading|Leora|magic|magician|imagine|Shital|shitol|shiitake|cocktail|badminton cock|shuttlecock
khuda hafez|khanka sharif|haram|halal|shala|bondhu|Hello!!!|soooo good|coool|hmmmm|5*4*3|a*b|*hello*|2 * 4|call me 01712345678|b4 class|gr8|i a m o k|a b c d|u r a q t|son of a teacher|suck it up
https://facebook.com/groups/ngc?id=12|www.youtube.com/watch?v=dQw4w9WgXcQ|user@example.com|kutta ta sundor|pod cast|ipod|nodir pare|sudir
বালক|বালিকা|বাল্য|বালতি|বালি|বালিশ|চোদ্দ|চোদ্দ তারিখ|উঁচুদরের মানুষ|প্রচোদনা|ধোনি|ধোনির খেলা|ধন্যবাদ|গুদাম|মাগরিব|মাগুর মাছ|হারাম|হালাল|ভালো আছি|পাঠশালা|আমার শালা|লেকচার শিট|কুকুরের বাচ্চা|কুত্তা|নদীর পোলা|খানকা শরীফ|আজ ছুটি|চুড়ি|কি রে|কী বা লাভ|তুমি কে|এ কী|মা কই|নটি বয়|নোয়াখালী সরকারি কলেজ|আমার সোনার বাংলা|সোনার দাম|সোনালী|শোনা যায়|হেডার|বাচ্চা
`.trim().split(/[|\n]/);

test("blocks abuse in English, Banglish and Bangla", () => {
  assert.deepEqual(blocked.filter((t) => !isAbusive(t)), []);
});
test("lets normal messages through", () => {
  assert.deepEqual(fine.filter((t) => isAbusive(t)), []);
});
test("stays fast on long and awkward messages", () => {
  const start = performance.now();
  for (const t of ["a ".repeat(500), "a".repeat(1000), "f*".repeat(500), "ক ".repeat(500), "ab!@$".repeat(200), "a*".repeat(499) + "a"]) isAbusive(t);
  assert.ok(performance.now() - start < 300, `took ${performance.now() - start}ms`);
});
