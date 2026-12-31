// Built-in food table, used to estimate nutrition and sort the shopping list.
// Values are rounded, typical figures per 100 g, so totals are estimates.
// name ; other names ; aisle ; kcal,protein,carbs,fat,fibre ; grams per cup ; grams each ; grams per other unit
const TABLE = `
apple;;produce;52,0.3,14,0.2,2.4;110;180;
arugula;rocket;produce;25,2.6,3.7,0.7,1.6;20;;bunch=100
asparagus;;produce;20,2.2,3.9,0.1,2.1;134;16;bunch=400
avocado;;produce;160,2,8.5,14.7,6.7;150;150;
banana;;produce;89,1.1,23,0.3,2.6;150;118;
basil;;produce;23,3.2,2.7,0.6,1.6;24;1;bunch=50
beet;beetroot;produce;43,1.6,9.6,0.2,2.8;136;100;bunch=350
bell pepper;red pepper,yellow pepper,orange pepper,roasted red pepper;produce;31,1,6,0.3,2.1;149;150;
blueberry;;produce;57,0.7,14.5,0.3,2.4;148;1.5;
berries;mixed berry,strawberry,raspberry,blackberry;produce;45,0.9,10,0.4,4;145;10;
bok choy;pak choi;produce;13,1.5,2.2,0.2,1;70;150;head=300
broccoli;broccolini;produce;34,2.8,7,0.4,2.6;90;300;head=400,bunch=400
brussels sprout;brussel sprout;produce;43,3.4,9,0.3,3.8;88;19;
butternut squash;winter squash,acorn squash,delicata squash;produce;45,1,12,0.1,2;140;900;
cabbage;red cabbage,napa cabbage,savoy cabbage;produce;25,1.3,5.8,0.1,2.5;89;900;head=900
carrot;;produce;41,0.9,9.6,0.2,2.8;120;61;bunch=350
cauliflower;;produce;25,1.9,5,0.3,2;107;600;head=600
celery;celery stalk;produce;14,0.7,3,0.2,1.6;101;40;stalk=40,bunch=450
chard;swiss chard,rainbow chard;produce;19,1.8,3.7,0.2,1.6;36;50;bunch=300
chive;;produce;30,3.3,4.4,0.7,2.5;48;1;bunch=25
cilantro;coriander leaf,fresh coriander;produce;23,2.1,3.7,0.5,2.8;16;1;bunch=50
corn;sweetcorn,corn kernel;produce;86,3.3,19,1.4,2;145;100;ear=100
cucumber;english cucumber,persian cucumber;produce;15,0.7,3.6,0.1,0.5;120;300;
dill;;produce;43,3.5,7,1.1,2.1;9;1;bunch=40
eggplant;aubergine;produce;25,1,6,0.2,3;82;450;
fennel;fennel bulb;produce;31,1.2,7,0.2,3.1;87;234;bulb=234
garlic;garlic clove;produce;149,6.4,33,0.5,2.1;136;3;clove=3,head=40
ginger;fresh ginger,ginger root;produce;80,1.8,18,0.8,2;96;15;piece=15,inch=11
grapefruit;;produce;42,0.8,11,0.1,1.6;230;250;
grapes;grape;produce;69,0.7,18,0.2,0.9;151;5;
green bean;string bean,haricot vert;produce;31,1.8,7,0.2,2.7;100;6;
hot chile;jalapeno,serrano,green chile,green chilli,red chilli,red chile,chilli,chile,green chili,red chili;produce;40,1.9,9,0.4,1.5;90;14;
kale;lacinato kale,cavolo nero,winter green;produce;35,2.9,4.4,1.5,4.1;25;;bunch=250
leek;;produce;61,1.5,14,0.3,1.8;89;150;
lemon;lemon juice,lemon zest;produce;29,0.7,8,0.2,1.5;240;50;
lettuce;romaine,romaine heart,little gem,mixed green,salad green,baby green,butter lettuce;produce;17,1.2,3.3,0.3,2.1;47;300;head=400
lime;lime juice,lime zest;produce;30,0.7,9,0.2,1.5;240;40;
mango;;produce;60,0.8,15,0.4,1.6;165;300;
mint;mint leaf;produce;44,3.3,8.4,0.7,6.8;25;1;bunch=40
mushroom;cremini,shiitake,button mushroom,portobello;produce;22,3.1,3.3,0.3,1;80;18;
onion;yellow onion,white onion,red onion,sweet onion;produce;40,1.1,9.3,0.1,1.7;150;130;
orange;blood orange,orange juice,orange zest,clementine;produce;47,0.9,12,0.1,2.4;200;140;
parsley;flat-leaf parsley,italian parsley;produce;36,3,6.3,0.8,3.3;40;1;bunch=60
pea;frozen pea,green pea;frozen;81,5.4,14.5,0.4,5.7;140;;
pear;;produce;57,0.4,15,0.1,3.1;140;178;
pomegranate seed;pomegranate;produce;83,1.7,19,1.2,4;170;250;
potato;baby potato,new potato,yukon gold potato;produce;77,2,17,0.1,2.2;150;170;
radicchio;endive,escarole;produce;23,1.4,4.5,0.3,1;40;250;head=250
radish;;produce;16,0.7,3.4,0.1,1.6;116;10;bunch=150
rosemary;fresh rosemary;produce;131,3.3,21,5.9,14;28;2;sprig=2
scallion;green onion,spring onion;produce;32,1.8,7.3,0.2,2.6;100;15;bunch=100
shallot;;produce;72,2.5,17,0.1,3.2;160;30;
snap pea;snow pea,sugar snap pea;produce;42,2.8,7.5,0.2,2.6;98;4;
spinach;baby spinach;produce;23,2.9,3.6,0.4,2.2;30;;bunch=300
sweet potato;yam;produce;86,1.6,20,0.1,3;133;130;
thyme;fresh thyme;produce;101,5.6,24,1.7,14;40;1;sprig=1
tomato;cherry tomato,grape tomato,roma tomato,plum tomato;produce;18,0.9,3.9,0.2,1.2;160;120;
zucchini;courgette,summer squash;produce;17,1.2,3.1,0.3,1;124;200;
chicken breast;boneless skinless chicken breast;meat;120,22.5,0,2.6,0;140;200;
chicken thigh;chicken,boneless skinless chicken thigh;meat;140,19.5,0,6.5,0;140;110;
ground turkey;turkey,minced turkey;meat;150,19.5,0,8,0;225;;
ground beef;beef,minced beef,beef mince,lean ground beef,steak,flank steak;meat;176,20,0,10,0;225;;
pork;pork tenderloin,pork chop,pork loin;meat;143,21,0,6,0;140;170;
bacon;pancetta;meat;417,13,1,40,0;;28;slice=28
sausage;chicken sausage,italian sausage;meat;200,16,3,14,0;;85;
salmon;salmon fillet;meat;208,20,0,13,0;;170;fillet=170,piece=170
smoked salmon;lox;meat;117,18,0,4.3,0;136;;slice=20
white fish;cod,halibut,haddock,tilapia,cod fillet,sea bass,pollock;meat;82,18,0,0.7,0;;170;fillet=170,piece=170
shrimp;prawn;meat;85,20,0.2,0.5,0;145;12;
tuna;canned tuna,tuna in olive oil;cans;130,26,0,2.5,0;150;;can=110
sardine;canned sardine;cans;208,25,0,11.5,0;149;;can=92
anchovy;anchovy fillet;cans;210,29,0,9.7,0;;4;fillet=4
tofu;extra-firm tofu,firm tofu,silken tofu;produce;130,14,3,7.5,1.5;250;400;block=400,package=400
tempeh;;produce;192,20,7.6,11,5;166;227;package=227
egg;large egg;dairy;143,12.6,0.7,9.5,0;243;50;
milk;whole milk,skim milk,2% milk;dairy;55,3.4,5,2.5,0;244;;
oat milk;almond milk,soy milk,plant milk;dairy;45,1,6.5,1.5,0.6;240;;
greek yogurt;yogurt,plain yogurt,skyr,greek yoghurt,yoghurt;dairy;75,9.5,4,2.3,0;245;;
butter;unsalted butter;dairy;717,0.9,0.1,81,0;227;;stick=113
ghee;;dairy;876,0.3,0,99.5,0;205;;
feta;feta cheese;dairy;265,14,4,21,0;150;;
goat cheese;chevre;dairy;264,18.5,0.5,21,0;140;;
parmesan;parmesan cheese,parmigiano,pecorino;dairy;420,36,8,28,0;90;;
cheddar;cheddar cheese,cheese,gruyere,monterey jack;dairy;403,24,2,33,0;113;;slice=28
mozzarella;mozzarella cheese,burrata;dairy;280,22,2.5,20,0;113;;ball=225
cream cheese;boursin,soft cheese;dairy;342,6,4,34,0;232;;
ricotta;ricotta cheese;dairy;160,11,4,11,0;246;;
cottage cheese;;dairy;90,11.5,4,3.2,0;226;;
halloumi;;dairy;320,22,2,25,0;;225;block=225
cream;heavy cream,whipping cream;dairy;340,2.8,2.8,36,0;238;;
sour cream;creme fraiche;dairy;195,2.4,4.6,19,0;230;;
hummus;;dairy;200,7,15,13,5.5;246;;
rice;white rice,jasmine rice,basmati rice;grains;360,7,79,0.7,1.3;190;;
brown rice;;grains;365,7.5,76,2.8,3.5;190;;
quinoa;;grains;368,14,64,6,7;170;;
farro;barley,pearl barley,pearled farro,freekeh;grains;345,12,71,2.2,10;190;;
bulgur;bulgur wheat;grains;342,12,76,1.3,12.5;140;;
couscous;pearl couscous;grains;376,13,77,0.6,5;173;;
oats;oat,rolled oats,rolled oat,steel-cut oat,old-fashioned oat;grains;379,13,68,6.5,10;85;;
pasta;spaghetti,penne,rigatoni,orzo,whole-wheat pasta,linguine,fusilli;grains;360,13,72,1.8,5;100;;
soba;soba noodle,buckwheat noodle;grains;336,14,72,0.7,4;;;bundle=90
noodle;lo mein noodle,rice noodle,ramen noodle,udon,udon noodle;grains;350,8,76,1.5,2;;;
bread;whole-grain bread,sourdough,sourdough bread,whole-wheat bread,toast;grains;250,10,45,3.5,6;;45;slice=45,loaf=700
pita;pita bread,flatbread,naan;grains;275,9,55,1.5,4;;64;
tortilla;flour tortilla,whole-wheat tortilla;grains;300,8,50,7.5,4;;64;
corn tortilla;;grains;218,5.7,45,2.9,6.3;;26;
lavash;lavash wrap,wrap;grains;275,9,56,1.5,3;;70;
flour;all-purpose flour,whole-wheat flour;grains;362,10.5,75,1.1,4;125;;
breadcrumb;panko;grains;395,13,72,5.3,4.5;80;;
polenta;cornmeal,grits;grains;365,8,77,2.5,5;160;;
granola;muesli;grains;450,11,60,18,7;110;;
chickpea;garbanzo,garbanzo bean,canned chickpea;cans;139,7,22,2.5,6.4;160;;can=250
white bean;cannellini bean,cannellini,great northern bean,navy bean,butter bean,lima bean;cans;115,7.5,21,0.5,6;170;;can=250
black bean;pinto bean,kidney bean;cans;115,7.5,21,0.5,7.5;170;;can=250
lupini;lupini bean;cans;119,15.6,9.9,2.9,2.8;166;;jar=300
lentil;green lentil,brown lentil,french lentil,puy lentil,red lentil,black lentil,beluga lentil;grains;352,25,63,1.1,11;195;;can=250
canned tomato;crushed tomato,diced tomato,tomato puree,tomato passata,canned whole tomato,can tomato,fire-roasted tomato;cans;25,1.2,5,0.2,1.6;240;;can=400
sun-dried tomato;sundried tomato;cans;213,5,23,14,5.8;110;5;
tomato paste;;cans;82,4.3,19,0.5,4.1;262;;can=170
coconut milk;;cans;180,1.8,3,18,0.3;240;;can=400
light coconut milk;lite coconut milk;cans;65,0.6,2,6,0;240;;can=400
stock;chicken stock,vegetable stock,chicken broth,vegetable broth,broth,bone broth;cans;6,0.5,0.6,0.1,0;240;;
olive;green olive,kalamata olive,castelvetrano olive,black olive;cans;130,0.9,5,12,3.2;135;4;
caper;;cans;23,2.4,4.9,0.9,3.2;136;;
artichoke;artichoke heart;cans;53,2.9,11,0.2,5.7;168;;can=240,jar=240
kimchi;sauerkraut;cans;20,1.2,3.5,0.4,2;150;;
preserved lemon;;cans;30,0.8,7,0.3,3;150;40;
olive oil;extra-virgin olive oil;oils;884,0,0,100,0;216;;
neutral oil;oil,vegetable oil,canola oil,avocado oil,grapeseed oil,sunflower oil,cooking spray,coconut oil;oils;884,0,0,100,0;218;;
sesame oil;toasted sesame oil;oils;884,0,0,100,0;218;;
vinegar;red wine vinegar,white wine vinegar,sherry vinegar,apple cider vinegar,rice vinegar;oils;20,0,0.6,0,0;240;;
balsamic vinegar;balsamic;oils;88,0.5,17,0,0;255;;
soy sauce;tamari,coconut aminos;oils;55,8.5,5,0.4,0.6;255;;
fish sauce;;oils;35,5,3.6,0,0;288;;
dijon mustard;mustard,wholegrain mustard;oils;66,4.4,5,4,3.3;249;;
mayonnaise;mayo;oils;680,1,0.6,75,0;220;;
pilpelchuma;;oils;250,5,20,17,9;240;;
harissa;harissa paste,rose harissa;oils;90,2,10,5,4;240;;
miso;white miso,miso paste;oils;198,12.8,25,6,5.4;275;;
tahini;;oils;595,17,21,54,9.3;240;;
peanut butter;almond butter,nut butter,cashew butter;oils;600,22,21,51,7;256;;
hot sauce;sriracha,chili crisp,chilli crisp;oils;60,1,10,2,1;250;;
curry paste;red curry paste,green curry paste,thai curry paste;oils;110,2,15,5,4;240;;
pesto;;oils;420,5,6,42,2;230;;
salsa;salsa verde;oils;36,1.5,7,0.2,2;260;;
honey;;oils;304,0.3,82,0,0.2;340;;
maple syrup;;oils;260,0,67,0,0;320;;
sugar;brown sugar,granulated sugar;oils;387,0,100,0,0;200;;
white wine;red wine,wine;oils;82,0.1,2.6,0,0;236;;
almond;sliced almond,slivered almond;nuts;579,21,22,50,12.5;140;1.2;
walnut;;nuts;654,15,14,65,6.7;110;4;
cashew;;nuts;553,18,30,44,3.3;135;1.6;
pistachio;;nuts;560,20,27,45,10.6;123;0.7;
shredded coconut;desiccated coconut,coconut flake,flaked coconut;nuts;660,6.9,24,64,16;85;;
macadamia;macadamia nut;nuts;718,8,14,76,8.6;134;2.5;
peanut;;nuts;567,26,16,49,8.5;146;1;
pecan;hazelnut;nuts;680,11,15,68,9.6;105;2;
pine nut;;nuts;673,14,13,68,3.7;135;;
sesame seed;;nuts;573,18,23,50,12;144;;
pumpkin seed;pepita,sunflower seed;nuts;570,28,14,48,7;130;;
chia seed;chia,flaxseed,flax seed,hemp seed;nuts;490,18,38,32,32;165;;
date;medjool date;nuts;277,1.8,75,0.2,6.7;150;24;
raisin;dried cranberry,dried cherry,currant;nuts;305,2.5,80,0.6,4.5;150;;
dried apricot;;nuts;241,3.4,63,0.5,7.3;130;8;
dark chocolate;chocolate,chocolate chip;nuts;560,7,48,38,9;170;;
edamame;shelled edamame;frozen;121,12,9,5,5;155;;
salt;kosher salt,sea salt,flaky salt;spices;0,0,0,0,0;290;;
black pepper;pepper,ground pepper;spices;0,0,0,0,0;110;;
red pepper flake;chili flake,chile flake,chilli flake,aleppo pepper,cayenne,urfa biber;spices;300,12,55,14,27;90;;
cumin;ground cumin,cumin seed;spices;375,18,44,22,10;96;;
paprika;smoked paprika,sweet paprika;spices;282,14,54,13,35;109;;
turmeric;ground turmeric;spices;312,9.7,67,3.3,23;150;;
cinnamon;ground cinnamon,cinnamon stick;spices;247,4,81,1.2,53;125;3;
ground coriander;coriander seed;spices;298,12,55,18,42;80;;
curry powder;garam masala;spices;325,14,56,14,53;100;;
chili powder;chilli powder;spices;282,13,50,14,35;128;;
oregano;dried oregano,dried thyme,italian seasoning,dried herb,herbes de provence;spices;265,9,69,4.3,42;48;;
za'atar;zaatar;spices;300,11,45,12,25;100;;
fennel seed;caraway,caraway seed,mustard seed,nigella seed;spices;345,16,52,15,40;95;;
bay leaf;;spices;0,0,0,0,0;;0.3;leaf=0.3
vanilla;vanilla extract;spices;288,0,13,0,0;208;;
baking powder;baking soda,cornstarch,yeast;spices;200,0,48,0,0;200;;
water;ice,ice water,boiling water;none;0,0,0,0,0;240;;
`;

export const AISLES = [
  ['produce', 'Produce'], ['meat', 'Meat and fish'], ['dairy', 'Dairy and eggs'],
  ['grains', 'Grains and bread'], ['cans', 'Cans and jars'], ['oils', 'Oils and condiments'],
  ['nuts', 'Nuts and dried fruit'], ['frozen', 'Frozen'], ['spices', 'Spices'], ['other', 'Everything else'],
];

export const NUTRIENTS = ['kcal', 'protein', 'carbs', 'fat', 'fiber'];

// Foods that read better in the plural on a shopping list.
const PLURALS = new Set(['brussels sprout', 'egg', 'chickpea', 'white bean', 'black bean', 'green bean', 'snap pea', 'pea', 'date', 'olive', 'caper', 'lentil', 'mushroom', 'blueberry',
  'oat', 'almond', 'walnut', 'cashew', 'pistachio', 'peanut', 'pecan', 'pine nut', 'sesame seed', 'pumpkin seed', 'chia seed', 'fennel seed', 'pomegranate seed', 'raisin', 'dried apricot',
  'canned tomato', 'sun-dried tomato', 'corn tortilla', 'red pepper flake', 'artichoke', 'sardine', 'breadcrumb']);
export const listName = (name) => (!PLURALS.has(name) ? name : name.endsWith('y') ? `${name.slice(0, -1)}ies` : `${name}${/(?:tomato|ch)$/.test(name) ? 'es' : 's'}`);

const IRREGULAR = { leaves: 'leaf', chillies: 'chilli', chilies: 'chili', halves: 'half', loaves: 'loaf', berries: 'berry', couscous: 'couscous', hummus: 'hummus', asparagus: 'asparagus', molasses: 'molasses', swiss: 'swiss', brussels: 'brussels' };

export function singular(word) {
  if (IRREGULAR[word]) return IRREGULAR[word];
  if (word.length < 4 || word.endsWith('ss')) return word;
  if (word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (/(tomato|potato|mango)es$/.test(word) || /(sh|ch|x)es$/.test(word)) return word.slice(0, -2);
  return word.endsWith('s') ? word.slice(0, -1) : word;
}

export function normalise(text) {
  return String(text).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9%' -]/g, ' ').split(/\s+/).filter(Boolean).map(singular).join(' ');
}

export const FOODS = TABLE.trim().split('\n').map((line) => {
  const [name, aliases, aisle, per100, cup, each, units] = line.split(';');
  const values = per100.split(',').map(Number);
  return {
    name, aisle,
    aliases: [name, ...aliases.split(',').filter(Boolean)].map(normalise),
    per100: Object.fromEntries(NUTRIENTS.map((key, i) => [key, values[i]])),
    cup: Number(cup) || null, each: Number(each) || null,
    units: Object.fromEntries((units || '').split(',').filter(Boolean).map((u) => {
      const [unit, grams] = u.split('=');
      return [unit, Number(grams)];
    })),
  };
});

const INDEX = FOODS.flatMap((food) => food.aliases.map((alias) => ({ alias, food })))
  .sort((a, b) => b.alias.length - a.alias.length);

const search = (text) => {
  const padded = ` ${text} `;
  return INDEX.find(({ alias }) => padded.includes(` ${alias} `))?.food ?? null;
};

/** Finds the food a phrase is about. The words before the first comma win. */
export function findFood(phrase) {
  const [head] = String(phrase).split(',');
  return search(normalise(head)) ?? search(normalise(phrase));
}

// Common groups people avoid. Matching is by name only, so it is a convenience, not an allergy check.
export const AVOID_GROUPS = {
  nut: ['almond', 'walnut', 'cashew', 'pistachio', 'macadamia', 'peanut', 'pecan', 'pine nut', 'peanut butter', 'pesto'],
  dairy: ['milk', 'greek yogurt', 'butter', 'ghee', 'feta', 'goat cheese', 'parmesan', 'cheddar', 'mozzarella', 'cream cheese', 'ricotta', 'cottage cheese', 'halloumi', 'cream', 'sour cream', 'pesto'],
  fish: ['salmon', 'smoked salmon', 'white fish', 'tuna', 'sardine', 'anchovy', 'fish sauce'],
  shellfish: ['shrimp'],
  meat: ['chicken breast', 'chicken thigh', 'ground turkey', 'ground beef', 'pork', 'bacon', 'sausage'],
  gluten: ['farro', 'bulgur', 'couscous', 'pasta', 'noodle', 'soba', 'bread', 'pita', 'tortilla', 'lavash', 'flour', 'breadcrumb', 'soy sauce'],
  soy: ['tofu', 'tempeh', 'soy sauce', 'miso', 'edamame'],
};
