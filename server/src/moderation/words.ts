/**
 * Abusive words blocked in chats. This is the file to edit to block or allow something.
 *
 * - exact:    the whole word must match (use this for short words that hide inside normal ones)
 * - prefixes: any word starting with this ("chud" catches chudi, chudani, chudir...)
 * - phrases:  several words in a row; `a|b` means either spelling
 * - allowed:  normal words that would otherwise be caught (any word starting with these)
 *
 * Write everything in lower case. Tricks like f*ck, f.u.c.k, sh1t and fuuuck are handled in filter.ts.
 */
const list = (s: string) => s.trim().split(/\s+/);

export const exact = list(`
  fck fuk fuking fukin fcking fkn phuck stfu kys
  shit shits shitty shithead shitting shithole bullshit
  asshole assholes arsehole arseholes asshat dumbass jackass
  dick dicks dickhead dickheads pussy pussies cunt cunts slut sluts slutty whore whores
  bastard bastards motherfucker mofo cocksucker cocksuckers wanker wankers twat twats
  faggot faggots retard retards retarded blowjob handjob

  bal baal baler baaler balchal baalchal balsal
  magi maagi magir maagir magira magider magire magike magibaz magibaj
  khankir khangkir khanki khangki khanky
  cudi cuda cudir cudani cudina cudbo codna xudi xuda xudir
  voda bhoda vudai bhudai bhodar vodar bhodai vodai
  dhon dhoner dhonta guder putki putkir putkite
  lewra lawra laora lewrar lund lauda lavda lowda
  randi rendi randir rendir chinal jaura jawra luccha lucca
  chut chutiya chutia chutiye chutmarani chutmaranir podmarani gudmarani guamara
  heda hedar heday hedda sona
  harami haramir haramjada haramjadi haramzada haramzadi haramjadar
  bessha beshya bessa besshar

  বাল বালের বালডা বালটা বালছাল বালেরে বালগুলা
  মাগি মাগির মাগিরা মাগিদের মাগিরে মাগিকে মাগিটা মাগিবাজ মাগিপাড়া
  মাগী মাগীর মাগীরা মাগীদের মাগীরে মাগীকে মাগীটা মাগীবাজ মাগীপাড়া
  ধোন ধোনের ধোনে ধোনটা গুদ গুদে গুদের গুদমারানি গুদমারানী
  পোদ পোদে পোদের পোঁদ পোঁদে পোঁদের পোদমারানি পোঁদমারানি
  ভোদা ভোদার ভোদায় ভোদাই ভুদা ভুদার পুটকি পুটকির পুটকিতে
  লেওড়া ল্যাওড়া লাওড়া লেওড়ার ল্যাওড়ার
  চুত চুতিয়া চুতমারানি চুতমারানির চুতমারানী
  রেন্ডি রেন্ডির রান্ডি রান্ডির ছিনাল জাউরা জাউরার জারজ লুচ্চা লুইচ্চা
  হেডা হেডায় হ্যাডা সোনা
  বেশ্যা বেশ্যার বেশ্যাদের
`);

export const prefixes = list(`
  fuck motherfuck bitch faggot
  chud chod
  madarchod madarchud maderchod maderchud motherchod matherchod
  banchod banchud bainchod bainchud behenchod behnchod bhenchod benchod vainchod vaichod
  bokachod bokachud bukachod bokacod
  khankirp khankirs khankim khankimagi

  চুদ চোদ খানকি খানকী খাঙ্কি খাংকি
  মাদারচোদ মাদারচুদ মাদারচোত বোকাচোদ বোকাচুদ বাইনচোদ বাইঞ্চোদ বানচোদ বাঞ্চোদ বইনচোদ ভাইচোদ
  হারামি হারামী হারামজাদ
`);

export const phrases = [
  "kuttar|kutter|kuttr|kutar baccha|bachcha|bachha|bacca|bacha|baccah|bascha",
  "shuorer|suorer|shuarer|suarer|shuyorer|suyorer|shuworer baccha|bachcha|bachha|bacca|bacha|bascha",
  "sudir|shudir vai|bhai|pola|put|pula",
  "mangir|manger|notir|nodir|natir pola|put|pula|fut",
  "gua|pod|putki mari|mara|marbo|marmu|marte|mar|marani",
  "kill yourself|urself",
  "son of a bitch",
  "suck my",
  "কুত্তার|কুত্তার|শুয়োরের|শুয়রের|শুওরের|শূয়োরের|শূকরের বাচ্চা|বাচ্ছা|বাছা",
  "মাঙ্গির|মাংগির|নটির পোলা|পুত|পুলা",
  "গুয়া|পোদ|পোঁদ মারি|মারা|মারব|মারবো|মারমু",
  "ফাক ইউ",
];

export const allowed = list(`
  choddo chodda choddogram chodde chudidar
  চোদ্দ চোদ্দো
`);
