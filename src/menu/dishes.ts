/**
 * What a tavern's kitchen can put on the table (src/menu/menu.ts builds a menu from these).
 *
 * Every line here is the app's own: the names of the old English and French dishes are the ones the
 * cookbooks of the 1300s and 1400s give them (The Forme of Cury, the two fifteenth-century cookery
 * books edited by Thomas Austin, the Liber Cure Cocorum, the Viandier, the Ménagier de Paris), the
 * spice road ones come from the cooking of Baghdad, Persia and beyond, and what each one is, is said
 * in our own words. Nothing is copied from Medieval Cookery (medievalcookery.com), which the GM's
 * note only links to. The world of the menu is a made-up one where the spice road and the ships to
 * the far shore both run, so potatoes ("earth-apples"), tomatoes ("love-apples"), maize, cacao and a
 * few herbs no medieval cook had are in on purpose (the owner's choice).
 */
import type { SeasonFeel } from '../db'

export type Course = 'drink' | 'bread' | 'pottage' | 'meat' | 'pie' | 'fish' | 'white' | 'greens' | 'sweet'
export const COURSES: Course[] = ['drink', 'bread', 'pottage', 'meat', 'pie', 'fish', 'white', 'greens', 'sweet']

/** Where a dish comes from: c common fare anywhere, e the old English books, f the old French ones, x the spice road. */
export type Fare = 'c' | 'e' | 'f' | 'x'

export interface Dish {
  id: string
  /** Its name on the board: the period's own name for an old dish. */
  name: string
  /** What it is, plainly, starting small so it reads on after the name. */
  says: string
  course: Course
  /** What it costs in farthings (quarter pennies), beside a mug of good ale at 1.5. */
  cost: number
  /** The plainest and the grandest house that serves it: 0 alehouse, 1 roadside inn, 2 good inn, 3 merchant's table. */
  house: [number, number]
  fare: Fare
  /** Has meat in it: not served on a fish day. */
  flesh?: true
  /** Only in these seasons. */
  when?: SeasonFeel[]
  /** How it is sold: "a mug", "a bowl". */
  unit?: string
  /** A word to search the real recipes for (old English and French dishes only). */
  find?: string
}

type Extra = { m?: 1; s?: string; u?: string; f?: string }
type Row = [id: string, name: string, says: string, cost: number, lo: number, hi: number, extra?: Extra]

const SEASONS: Record<string, SeasonFeel> = { w: 'winter', p: 'spring', s: 'summer', a: 'autumn' }
const UNIT: Partial<Record<Course, string>> = { drink: 'a mug', pottage: 'a bowl', bread: 'a loaf' }

const make = (course: Course, fare: Fare, rows: Row[]): Dish[] =>
  rows.map(([id, name, says, cost, lo, hi, x = {}]) => ({
    id,
    name,
    says,
    course,
    cost,
    house: [lo, hi],
    fare,
    ...(x.m || course === 'meat' ? { flesh: true as const } : {}),
    ...(x.s ? { when: [...x.s].map((l) => SEASONS[l]) } : {}),
    ...(x.u !== undefined ? (x.u ? { unit: x.u } : {}) : UNIT[course] ? { unit: UNIT[course] } : {}),
    ...(x.f ? { find: x.f } : {}),
  }))

/** The mug the prices are measured against: "a mug of ale costs … here" is this one. */
export const ALE = 'ale'
export const ALE_COST = 1.5

export const DISHES: Dish[] = [
  // ---------------------------------------------------------------- to drink
  ...make('drink', 'c', [
    [ALE, 'Good ale', 'the house’s own brew, a few days old', ALE_COST, 0, 3],
    ['small-ale', 'Small ale', 'thin, weak and safe; what everyone drinks all day', 0.5, 0, 2],
    ['strong-ale', 'Strong ale', 'the first running of the mash; it goes to the head', 2.5, 0, 3],
    ['cider', 'Cider', 'pressed apples, sharp and cloudy', 1, 0, 3],
    ['perry', 'Perry', 'cider made of pears, soft and sweet', 1.5, 0, 2],
    ['mead', 'Mead', 'honey wine, golden and strong', 4, 1, 3, { u: 'a cup' }],
    ['buttermilk', 'Buttermilk', 'what is left in the churn, cool and sour', 0.5, 0, 1],
    ['red-wine', 'Red wine', 'from the barrel, rough but honest', 2.5, 1, 3, { u: 'a cup' }],
    ['cacao', 'Bitter cacao', 'roasted cacao beaten to a froth in hot water, with red pepper', 6, 2, 3, { u: 'a cup' }],
  ]),
  ...make('drink', 'e', [
    ['bragot', 'Bragot', 'ale brewed a second time with honey and spice', 3, 1, 3, { f: 'bragot' }],
    ['metheglin', 'Metheglin', 'mead steeped with herbs', 5, 2, 3, { u: 'a cup' }],
    ['hippocras', 'Hippocras', 'red wine with sugar, cinnamon and ginger, strained clear', 14, 2, 3, { u: 'a cup', f: 'ypocras' }],
    ['clarrey', 'Clarrey', 'wine sweetened with honey and spice', 12, 2, 3, { u: 'a cup', f: 'clarrey' }],
    ['posset', 'Posset', 'hot milk curdled with ale, taken at bedtime', 2, 0, 3],
    ['caudle', 'Caudle', 'warm ale thickened with egg yolk and a thread of saffron', 2.5, 1, 3, { f: 'cawdel' }],
    ['lambswool', 'Lambswool', 'hot ale with roasted apples, sugar and nutmeg', 3, 1, 3, { s: 'wa' }],
    ['rhenish', 'White wine', 'pale wine from the river valleys', 3, 2, 3, { u: 'a cup' }],
    ['malmsey', 'Malmsey', 'sweet, strong wine from the southern islands', 5, 2, 3, { u: 'a cup' }],
  ]),
  ...make('drink', 'f', [
    ['clairet', 'Vin clairet', 'light pink wine, drunk young', 2.5, 1, 3, { u: 'a cup' }],
    ['piment', 'Piment', 'wine with honey and pepper', 10, 2, 3, { u: 'a cup' }],
    ['bochet', 'Bochet', 'mead made from honey burnt dark, with a taste of toffee', 5, 2, 3, { u: 'a cup', f: 'bochet' }],
    ['tisane', 'Tisane', 'barley water with liquorice and figs, for the sick and the sober', 1, 0, 3, { f: 'tizanne' }],
  ]),
  ...make('drink', 'x', [
    ['sekanjabin', 'Sekanjabin', 'a syrup of mint, vinegar and honey in cold water', 2, 0, 3, { u: 'a cup' }],
    ['rose-sherbet', 'Rose sherbet', 'rosewater syrup stirred into cold water', 3, 1, 3, { u: 'a cup' }],
    ['fuqqa', 'Fuqqa', 'a light barley drink, fizzy, with mint; hardly strong at all', 1, 0, 2],
    ['kumis', 'Kumis', 'mare’s milk left to turn sharp and a little strong', 1.5, 0, 2, { u: 'a bowl' }],
    ['cha', 'Cha', 'dried leaves from the far east, steeped in hot water', 4, 1, 3, { u: 'a pot' }],
    ['rice-wine', 'Rice wine', 'clear and warm, served in small cups', 4, 1, 3, { u: 'a flask' }],
    ['nabidh', 'Nabidh', 'dates or raisins in water, left a few days to turn', 2, 0, 3, { u: 'a cup' }],
    ['laban', 'Laban', 'thick soured milk with salt', 1, 0, 2, { u: 'a cup' }],
    ['tamarind', 'Tamarind water', 'a sour-sweet brown drink from pressed pods', 2, 1, 3, { u: 'a cup' }],
    ['araq', 'Araq', 'a spirit of dates, clear as water and strong enough to burn', 6, 1, 3, { u: 'a small cup' }],
  ]),

  // ---------------------------------------------------------------- bread
  ...make('bread', 'c', [
    ['maslin', 'Maslin loaf', 'wheat and rye baked together, brown and filling', 1, 0, 3],
    ['rye', 'Rye loaf', 'dark, sour and heavy; it keeps a week', 1, 0, 1],
    ['bannock', 'Barley bannock', 'flat barley bread off the hearthstone', 0.5, 0, 1, { u: '' }],
    ['oatcakes', 'Oatcakes', 'thin oat rounds baked on an iron', 0.5, 0, 1, { u: 'three' }],
    ['horse-bread', 'Horse bread', 'peas, beans and bran; baked for the horses, eaten by the poor', 0.5, 0, 0],
    ['maize-cakes', 'Maize cakes', 'flat cakes of ground maize, toasted on a hot stone', 1, 0, 2, { u: 'three' }],
    ['white-loaf', 'White loaf', 'good wheat bread, the best this oven makes', 2, 1, 3],
  ]),
  ...make('bread', 'e', [
    ['cheat', 'Cheat bread', 'the everyday wheat loaf, with some of the bran left in', 1.5, 1, 3],
    ['wastel', 'Wastel bread', 'good white bread, one step below the finest', 2, 1, 3],
    ['manchet', 'Manchet', 'a small, fine white loaf for the best table', 2.5, 2, 3],
  ]),
  ...make('bread', 'f', [
    ['pain-bis', 'Pain bis', 'the brown household loaf', 1, 0, 2],
    ['pain-de-bouche', 'Pain de bouche', 'a soft white table loaf', 2.5, 2, 3],
  ]),
  ...make('bread', 'x', [
    ['nan', 'Nan', 'flatbread slapped onto the wall of a clay oven', 1, 0, 3, { u: 'two' }],
    ['kak', 'Ka’k', 'hard rings of biscuit bread with sesame, made to travel', 1, 0, 3, { u: 'a string' }],
  ]),

  // ---------------------------------------------------------------- from the pot
  ...make('pottage', 'c', [
    ['pease', 'Pease pottage', 'dried peas boiled soft with onion', 1.5, 0, 2],
    ['worts', 'Worts', 'greens and leeks from the garden, boiled in the pot', 1, 0, 1],
    ['bean-pottage', 'Bean pottage', 'broad beans stewed with onion and savory', 1.5, 0, 1],
    ['barley-broth', 'Barley broth', 'barley and roots simmered all day', 1.5, 0, 3],
    ['gruel', 'Oat gruel', 'oats boiled thin, with salt', 0.75, 0, 0],
    ['standing-pot', 'The standing pot', 'the pot that never leaves the fire: a bit of everything, topped up daily', 1.5, 0, 1, { m: 1 }],
    ['earth-apple-pottage', 'Earth-apple pottage', 'potatoes and leeks boiled to a thick soup, with chives', 1.5, 0, 2],
    ['love-apple-broth', 'Love-apple broth', 'tomatoes stewed with garlic and basil, poured over bread', 2, 0, 3, { s: 'sa' }],
    ['maize-bean-pot', 'Maize and bean pot', 'maize, beans and squash stewed together', 2, 0, 2],
    ['mutton-broth', 'Mutton broth', 'mutton, onions and herbs, with bread to sop it', 2.5, 0, 2, { m: 1 }],
    ['onion-sops', 'Sops in onion broth', 'onions fried soft and stewed in ale, poured over toast', 1.5, 0, 3],
    ['nettle', 'Nettle pottage', 'young nettle tops with oatmeal', 1, 0, 1, { s: 'p' }],
    ['mushroom-pottage', 'Mushroom pottage', 'field mushrooms and leeks', 2, 0, 3, { s: 'a' }],
    ['turnip-pottage', 'Turnip pottage', 'turnips mashed in their broth with butter', 1, 0, 1, { s: 'wa' }],
    ['pumpkin-pottage', 'Pumpkin pottage', 'squash stewed soft with onion and sage', 1.5, 0, 2, { s: 'wa' }],
    ['fire-pod-stew', 'Fire-pod stew', 'beans and beef stewed with hot red peppers', 2.5, 0, 2, { m: 1 }],
  ]),
  ...make('pottage', 'e', [
    ['frumenty', 'Frumenty', 'cracked wheat boiled in milk, yellow with saffron', 2, 1, 3, { f: 'furmenty' }],
    ['mortrews', 'Mortrews', 'pork and chicken pounded smooth and thickened with bread', 3, 1, 3, { m: 1, f: 'mortrews' }],
    ['blancmanger', 'Blancmanger', 'shredded capon and rice in almond milk, mild and sweet', 4, 2, 3, { m: 1, f: 'blank mang' }],
    ['jowtes', 'Jowtes', 'pot herbs boiled and chopped fine in almond milk', 1.5, 0, 2, { f: 'joutes' }],
    ['white-porray', 'White porray', 'the white of leeks stewed with onions', 1.5, 0, 2, { f: 'porre' }],
    ['caboches', 'Caboches in pottage', 'cabbage in broth with onions, leeks and saffron', 1.5, 0, 2, { m: 1, f: 'caboches' }],
    ['gourdes', 'Gourdes in pottage', 'gourd stewed with pork and saffron', 2, 1, 3, { m: 1, f: 'gourdes' }],
    ['funges', 'Funges', 'mushrooms and leeks in broth with pepper and saffron', 2.5, 1, 3, { m: 1, f: 'funges' }],
    ['bukkenade', 'Bukkenade', 'veal stewed with herbs and thickened with egg', 4, 2, 3, { m: 1, f: 'bukkenade' }],
    ['egurdouce', 'Egurdouce', 'kid or rabbit in a sweet and sour sauce of wine, raisins and onion', 4, 2, 3, { m: 1, f: 'egurdouce' }],
    ['mawmenny', 'Mawmenny', 'minced capon in spiced, sweetened wine', 6, 3, 3, { m: 1, f: 'mawmenee' }],
    ['charlet', 'Charlet', 'pork boiled in milk and set with egg', 3, 1, 3, { m: 1, f: 'charlet' }],
    ['drepee', 'Drepee', 'small birds in almond milk with fried onions', 5, 2, 3, { m: 1, f: 'drepee' }],
    ['gruel-forced', 'Gruel forced', 'oatmeal gruel made rich with pounded pork', 2, 0, 2, { m: 1, f: 'grewel' }],
    ['perrey', 'Perrey of peson', 'peas boiled soft, then cooked again with onions, oil and saffron', 2, 1, 3, { f: 'perrey' }],
    ['roo-broth', 'Roo broth', 'venison simmered in its own broth with wine', 5, 2, 3, { m: 1, f: 'roo broth' }],
    ['bruet-almayne', 'Bruet of Almayne', 'rabbit or kid in almond milk with ginger', 4, 2, 3, { m: 1, f: 'almayn' }],
    ['garbage', 'Garbage', 'the heads, feet and livers of chickens stewed in broth; nothing is wasted', 1.5, 0, 1, { m: 1, f: 'garbage' }],
    ['numbles', 'Numbles', 'the innards of a deer stewed in wine', 2.5, 1, 2, { m: 1, f: 'noumbles' }],
    ['sowpes-dorry', 'Sowpes dorry', 'onions stewed in wine and almond milk, on toasted bread', 2, 1, 3, { f: 'sowpes dorry' }],
  ]),
  ...make('pottage', 'f', [
    ['cretonnee', 'Cretonnée de pois nouveaux', 'fresh peas in milk with ginger and saffron, and fried chicken', 4, 2, 3, { m: 1, s: 'ps', f: 'cretonnee' }],
    ['poree-cresson', 'Porée de cresson', 'watercress chopped and stewed', 1.5, 0, 2, { f: 'cresson' }],
    ['poree-blanche', 'Porée blanche', 'white leeks stewed in almond milk', 1.5, 0, 3, { f: 'poree' }],
    ['brouet-cannelle', 'Brouet de cannelle', 'poultry in a broth of almonds and cinnamon', 5, 2, 3, { m: 1, f: 'canelle' }],
    ['hochepot', 'Hochepot', 'poultry cut small and stewed with its livers', 3.5, 1, 3, { m: 1, f: 'hochepot' }],
    ['hericot', 'Héricot de mouton', 'mutton fried with onions and stewed with herbs', 3, 1, 3, { m: 1, f: 'hericot' }],
    ['comminee', 'Comminée d’almandes', 'poultry in almond milk, sharp with cumin', 4, 2, 3, { m: 1, f: 'comminee' }],
    ['brouet-vert', 'Brouet vertgay', 'meat in a bright green broth of parsley and sage', 4, 2, 3, { m: 1, f: 'vergay' }],
    ['pois-lard', 'Pois au lard', 'old peas boiled with bacon', 2, 0, 2, { m: 1 }],
    ['feves', 'Fèves frasées', 'broad beans skinned and stewed soft', 1.5, 0, 2, { f: 'feves' }],
  ]),
  ...make('pottage', 'x', [
    ['harisa', 'Harisa', 'wheat and mutton beaten to a smooth porridge, with cinnamon and melted fat', 3, 0, 3, { m: 1 }],
    ['tharid', 'Tharid', 'flatbread torn into meat broth', 2.5, 0, 2, { m: 1 }],
    ['mujaddara', 'Mujaddara', 'rice and lentils under onions fried dark', 2, 0, 3],
    ['isfanakhiya', 'Isfanakhiya', 'spinach and mutton with garlic, cumin and coriander', 3, 1, 3, { m: 1 }],
    ['adasiya', 'Adasiya', 'lentils cooked soft, sharp with vinegar', 2, 0, 3],
    ['khichri', 'Khichri', 'rice and split peas boiled together with butter', 2, 0, 3],
    ['lakhsha', 'Lakhsha', 'noodles dressed with garlic and soured milk', 2.5, 1, 3],
    ['congee', 'Congee', 'rice boiled long into a thin, soothing porridge', 1.5, 0, 2],
    ['dal', 'Dal', 'split pulses stewed with turmeric and ginger', 1.5, 0, 3],
  ]),

  // ---------------------------------------------------------------- off the spit and out of the pan
  ...make('meat', 'c', [
    ['collops', 'Collops of bacon', 'thick slices of bacon fried, with an egg if the hens are laying', 3, 0, 2],
    ['roast-hen', 'Roast hen', 'off the spit', 4, 0, 3, { u: 'a quarter' }],
    ['blood-pudding', 'Blood pudding', 'pig’s blood, oats and fat boiled in a gut', 2, 0, 2, { s: 'wa' }],
    ['sausages', 'Sausages', 'pork, sage and pepper in a skin, fried', 2.5, 0, 2],
    ['salt-beef', 'Boiled salt beef', 'beef from the brine barrel, with mustard', 3, 0, 2],
    ['roast-mutton', 'Roast mutton', 'a cut from the shoulder, with its dripping', 4, 1, 3],
    ['trotters', 'Pig’s trotters', 'boiled soft and eaten with vinegar', 1.5, 0, 1],
    ['rabbit', 'Rabbit on the spit', 'roasted whole and basted with butter', 5, 1, 2],
    ['turkey-cock', 'Roast turkey-cock', 'the great bird from over the sea, roasted with sage', 10, 2, 3, { u: 'a quarter' }],
    ['tripe', 'Tripe', 'ox stomach boiled tender with onions', 1.5, 0, 1],
    ['ham', 'Smoked ham', 'cut from the ham that hangs in the chimney', 3, 0, 2],
  ]),
  ...make('meat', 'e', [
    ['brawn', 'Brawn with mustard', 'pressed boar’s flesh, sliced cold', 4, 1, 3, { s: 'w', f: 'brawn' }],
    ['stubble-goose', 'Stubble goose', 'a goose fattened on the cut fields, with garlic sauce', 7, 2, 3, { s: 'a', u: 'a quarter' }],
    ['sauce-madame', 'Sauce madame', 'goose stuffed with quinces, pears, garlic and sage', 9, 3, 3, { u: 'a quarter', f: 'sawse madame' }],
    ['pigs-sage', 'Pigges in sauce sage', 'cold sucking pig in a sauce of sage, egg and vinegar', 5, 2, 3, { f: 'sawge' }],
    ['conies-syrup', 'Connynges in cyrip', 'rabbit in a syrup of wine, vinegar, currants and ginger', 6, 2, 3, { f: 'connynges' }],
    ['hare-civey', 'Hares in civey', 'hare stewed in its own blood with onions', 5, 1, 3, { f: 'cyue' }],
    ['chickens-endored', 'Chickens endored', 'roast chicken glazed gold with egg yolk and saffron', 7, 2, 3, { u: 'a quarter', f: 'endored' }],
    ['alows', 'Alows of beef', 'thin beef rolled round suet, onion and herbs, then roasted', 5, 2, 3, { f: 'alows' }],
    ['beef-stewed', 'Beef y-stewed', 'ribs of beef stewed with cinnamon, cloves and onions', 4, 1, 3, { f: 'beef y-stywyd' }],
    ['venison-frumenty', 'Venison with frumenty', 'roast venison laid on saffron wheat', 10, 3, 3, { f: 'venyson' }],
    ['cormarye', 'Cormarye', 'loin of pork roasted in red wine with garlic, coriander and caraway', 6, 2, 3, { f: 'cormarye' }],
    ['pumpes', 'Pumpes', 'pork meatballs with currants in an almond sauce', 4, 1, 3, { f: 'pumpes' }],
    ['peacock', 'Peacock in his hackle', 'roasted, then dressed again in its own skin and tail', 40, 3, 3, { f: 'pecok' }],
  ]),
  ...make('meat', 'f', [
    ['cive-veel', 'Civé de veel', 'veal fried and then stewed in wine with onions', 5, 2, 3, { f: 'cive' }],
    ['bourbelier', 'Bourbelier de sanglier', 'loin of wild boar basted with wine and spices', 9, 3, 3, { s: 'wa', f: 'bourbelier' }],
    ['froide-sauge', 'Froide sauge', 'cold chicken in a green sage sauce', 5, 2, 3, { s: 's', f: 'froide sauge' }],
    ['grave-oiselets', 'Gravé d’oiselets', 'small birds fried and stewed in a thick gravy', 5, 2, 3, { f: 'grave' }],
    ['galimafree', 'Galimafrée', 'yesterday’s roast mutton chopped and fried with onions and verjuice', 3, 0, 2, { f: 'galimafree' }],
    ['chevreau-cameline', 'Chevreau rôti, sauce cameline', 'roast kid with a sauce of cinnamon and vinegar', 7, 2, 3, { f: 'cameline' }],
    ['andouilles', 'Andouilles', 'smoked sausages of tripe', 2.5, 0, 2],
    ['porc-verjus', 'Porc rôti au verjus', 'roast pork with onions and the juice of sour grapes', 4.5, 1, 3],
    ['oie-jance', 'Oie à la jance', 'goose with a sauce of ginger and almonds', 8, 2, 3, { u: 'a quarter', f: 'jance' }],
  ]),
  ...make('meat', 'x', [
    ['sikbaj', 'Sikbaj', 'beef stewed in vinegar and honey with aubergines and almonds', 5, 1, 3],
    ['mishmishiya', 'Mishmishiya', 'lamb with dried apricots and saffron', 5, 1, 3],
    ['rummaniya', 'Rummaniya', 'meatballs in sour pomegranate juice with mint', 5, 1, 3],
    ['zirbaj', 'Zirbaj', 'chicken in a golden sauce of almonds, sugar, vinegar and saffron', 6, 2, 3],
    ['judhaba', 'Judhaba', 'a chicken roasted over a sweet bread pudding that catches the drippings', 8, 2, 3],
    ['buraniya', 'Buraniya', 'fried aubergine with lamb and coriander', 4, 1, 3],
    ['kabab', 'Kabab', 'pieces of lamb roasted on skewers over charcoal', 4, 0, 3, { u: 'two skewers' }],
    ['palaw', 'Palaw', 'rice steamed with mutton, carrots and raisins', 4, 1, 3],
    ['mantu', 'Mantu', 'steamed dumplings of minced mutton and onion', 3, 0, 3, { u: 'six' }],
    ['madira', 'Madira', 'meat cooked slowly in soured milk', 4, 1, 3],
  ]),

  // ---------------------------------------------------------------- baked
  ...make('pie', 'c', [
    ['pork-pie', 'Pork pie', 'minced pork in a hard crust; eat the lid or don’t', 4, 0, 3, { m: 1 }],
    ['pasty', 'Pasty', 'meat and onion folded in pastry, to eat in the hand', 3, 0, 2, { m: 1 }],
    ['eel-pie', 'Eel pie', 'eel in a crust with parsley', 4, 0, 2],
    ['leek-pie', 'Leek pie', 'leeks and soft cheese in a crust', 3, 0, 3],
    ['pigeon-pie', 'Pigeon pie', 'pigeons from the dovecote under a lid', 5, 1, 3, { m: 1 }],
    ['earth-apple-pie', 'Earth-apple pie', 'potatoes, onion and butter baked under a crust', 3, 0, 2],
    ['game-pie', 'Game pie', 'whatever the hunter brought, under one crust', 6, 1, 3, { m: 1, s: 'wa' }],
    ['herring-pie', 'Herring pie', 'herrings baked with currants and pears', 3.5, 1, 2],
  ]),
  ...make('pie', 'e', [
    ['great-pie', 'Great pie', 'beef, capon and wild fowl with dates and spices, in one great coffin of pastry', 10, 3, 3, { m: 1, f: 'grete pye' }],
    ['chewets', 'Chewets', 'small pies of chopped pork or chicken, fried or baked', 3, 1, 3, { m: 1, f: 'chewetes' }],
    ['tart-bry', 'Tart de Bry', 'soft cheese, egg yolks and ginger in a crust', 4, 1, 3, { f: 'tart de bry' }],
    ['ember-tart', 'Tart for an Ember day', 'onions, cheese, eggs and currants; no meat in it', 4, 1, 3, { f: 'ymbre' }],
    ['crustade', 'Crustade', 'an open tart of eggs and milk over veal or small birds', 5, 2, 3, { m: 1, f: 'crustade' }],
    ['lamprey-pie', 'Lampreys ybake', 'lamprey baked in wine and spices, the gravy drunk from the crust', 12, 3, 3, { f: 'lamprey' }],
    ['venison-pasty', 'Venison pasty', 'peppered venison sealed in a rye crust; it keeps a month', 7, 2, 3, { m: 1, f: 'venyson' }],
    ['tart-brymlent', 'Tart de brymlent', 'salmon, figs, raisins and apples in a crust, for a fasting day', 6, 2, 3, { f: 'brymlent' }],
  ]),
  ...make('pie', 'f', [
    ['tourte', 'Tourte d’herbes', 'chard, spinach and herbs with cheese and egg in a crust', 3.5, 1, 3, { f: 'tourte' }],
    ['paste-veel', 'Pasté de veel', 'minced veal and suet with ginger', 5, 1, 3, { m: 1 }],
    ['talmouses', 'Talmouses', 'little three-cornered cheese pastries', 3, 1, 3, { u: 'three', f: 'talmouse' }],
    ['rissoles', 'Rissoles', 'small fried pasties of chestnuts, figs and apples', 3, 1, 3, { u: 'three', f: 'rissoles' }],
    ['paste-norrois', 'Pastés norrois', 'small fried pasties of cod liver', 3, 1, 2, { u: 'three', f: 'norrois' }],
    ['paste-chapon', 'Pasté de chapon', 'capon baked in a crust', 5, 2, 3, { m: 1, u: 'a slice' }],
    ['paste-champignons', 'Pastés de champignons', 'small mushroom pasties with cheese and spice', 3, 1, 3, { s: 'a', u: 'three', f: 'champignons' }],
  ]),
  ...make('pie', 'x', [
    ['sanbusaj', 'Sanbusaj', 'fried three-cornered pasties of spiced meat', 3, 0, 3, { m: 1, u: 'three' }],
    ['bazmaward', 'Bazmaward', 'roast meat, mint and nuts rolled in flatbread and sliced', 4, 1, 3, { m: 1 }],
    ['samsa', 'Samsa', 'pastry baked in the clay oven, filled with squash and onion', 3, 0, 3, { u: 'two' }],
  ]),

  // ---------------------------------------------------------------- fish
  ...make('fish', 'c', [
    ['salt-herring', 'Salt herring', 'herring from the barrel, with mustard', 1.5, 0, 2],
    ['red-herring', 'Red herring', 'herring smoked hard and red', 1.5, 0, 2],
    ['stockfish', 'Stockfish', 'dried cod beaten soft with a hammer, then boiled with butter', 2, 0, 2],
    ['fried-eels', 'Fried eels', 'river eels cut and fried', 3, 0, 2],
    ['oysters', 'Oysters', 'raw, or roasted in the shell', 2, 0, 3, { s: 'wpa', u: 'a dozen' }],
    ['cockles', 'Cockles', 'boiled, with vinegar', 1, 0, 1, { u: 'a bowl' }],
    ['whelks', 'Whelks', 'boiled and eaten cold with vinegar', 1.5, 0, 2, { u: 'a bowl' }],
    ['fried-trout', 'Fried trout', 'from the stream, fried in butter with herbs', 4, 1, 3],
    ['salt-salmon', 'Salt salmon', 'salmon from the cask, soaked and boiled', 3, 1, 2],
    ['crayfish', 'Crayfish', 'boiled red, a heap of them', 2.5, 0, 2, { s: 's' }],
    ['fishermans-pot', 'The fisherman’s pot', 'whatever the boats or the weir gave, in one pot with saffron and tomatoes', 3, 0, 3, { u: 'a bowl' }],
    ['cod-earth-apples', 'Salt cod and earth-apples', 'salt cod and potatoes mashed together with garlic', 3, 0, 2],
  ]),
  ...make('fish', 'e', [
    ['pike-galentine', 'Pike in galentine', 'cold pike in a dark sauce of bread, vinegar and cinnamon', 8, 2, 3, { f: 'galentyne' }],
    ['sole-cyvee', 'Sole in cyvee', 'sole in a sauce of onions and wine', 5, 2, 3, { f: 'cyuee' }],
    ['muskels', 'Muskels in bruet', 'mussels in their own broth with wine, pepper and saffron', 2.5, 1, 3, { f: 'muskels' }],
    ['oysters-gravey', 'Oysters in gravey', 'oysters in almond milk and wine with ginger', 4, 2, 3, { f: 'oysters in gravey' }],
    ['porpoise', 'Frumenty with porpoise', 'saffron wheat with slices of porpoise, which counts as fish', 14, 3, 3, { f: 'porpeys' }],
    ['salmon-roast', 'Salmon roasted in sauce', 'salmon off the gridiron, in a sauce of wine, onions and cinnamon', 7, 2, 3, { f: 'samon' }],
    ['eels-sorre', 'Eels in sorre', 'eels in a red sauce of wine and onions', 4, 1, 3, { f: 'sorre' }],
    ['greenfish', 'Greenfish with green sauce', 'lightly salted cod with a sauce of parsley and mint', 3.5, 1, 3, { f: 'verde sawse' }],
    ['lobster', 'Lobster with vinegar', 'boiled and served cold in the shell', 5, 2, 3, { s: 's' }],
  ]),
  ...make('fish', 'f', [
    ['chaudume', 'Chaudumé de brochet', 'roast pike in a yellow sauce of verjuice, wine and saffron', 8, 2, 3, { f: 'chaudume' }],
    ['carpe', 'Carpe à l’estuvée', 'carp stewed in wine with onions', 5, 1, 3, { f: 'carpe' }],
    ['raie', 'Raie à l’ail camelin', 'skate with a sauce of garlic and cinnamon', 4, 1, 3, { f: 'raye' }],
    ['harengs', 'Harengs frais', 'fresh herring off the gridiron, with mustard', 2, 0, 2, { s: 'a' }],
    ['grave-loche', 'Gravé de loche', 'small river fish in a thick spiced gravy', 3.5, 1, 3, { f: 'loche' }],
    ['soringue', 'Soringue d’anguilles', 'eels in a sharp broth of onions and saffron', 4, 1, 3, { f: 'soringue' }],
  ]),
  ...make('fish', 'x', [
    ['samak-mashwi', 'Samak mashwi', 'a whole fish stuffed with walnuts and sumac and roasted', 5, 1, 3],
    ['samak-musakbaj', 'Samak musakbaj', 'fried fish soused in saffron vinegar with celery leaf', 4, 1, 3],
    ['tamarind-fish', 'Tamarind fish', 'river fish simmered in a sour tamarind sauce with ginger', 4, 1, 3],
    ['ginger-carp', 'Ginger-steamed carp', 'a whole carp steamed with ginger and green onion', 5, 2, 3],
    ['batarikh', 'Batarikh', 'salted, pressed fish roe, sliced thin', 5, 2, 3],
  ]),

  // ---------------------------------------------------------------- eggs and cheese
  ...make('white', 'c', [
    ['hard-cheese', 'Hard cheese', 'a wedge of the yellow cheese, with an onion', 1, 0, 3],
    ['green-cheese', 'Green cheese', 'fresh soft cheese, a few days old', 1, 0, 2, { s: 'ps' }],
    ['boiled-eggs', 'Boiled eggs', 'in the shell, with salt', 1, 0, 2, { u: 'three' }],
    ['fried-eggs', 'Fried eggs and bread', 'eggs fried in butter on a slice', 1.5, 0, 2],
    ['curds', 'Curds and whey', 'fresh curds in a bowl', 1, 0, 1, { s: 'ps' }],
    ['toasted-cheese', 'Toasted cheese', 'cheese melted on bread before the fire', 1.5, 0, 2],
    ['eggs-love-apples', 'Eggs in love-apples', 'eggs poached in a pan of stewed tomatoes and peppers', 2.5, 0, 3],
  ]),
  ...make('white', 'e', [
    ['erbolate', 'Erbolate', 'eggs beaten with a dozen garden herbs and baked', 2.5, 1, 3, { f: 'erbolat' }],
    ['tansy', 'Tansy', 'eggs fried green with the bitter juice of tansy', 2.5, 1, 3, { s: 'p', f: 'tansy' }],
    ['hanoney', 'Hanoney', 'eggs scrambled with fried onions', 2, 0, 2, { f: 'hanoney' }],
    ['pochee', 'Pochee', 'poached eggs in a sauce of milk, yolks and ginger', 3, 1, 3, { f: 'pochee' }],
    ['loseyns', 'Loseyns', 'broad noodles boiled in broth and layered with grated cheese and sweet spice', 4, 2, 3, { m: 1, f: 'loseyns' }],
    ['macrows', 'Macrows', 'noodles boiled and tossed with butter and cheese', 3, 1, 3, { f: 'macrows' }],
    ['ravioles', 'Ravioles', 'little parcels of cheese and egg, boiled and buttered', 4, 2, 3, { f: 'rauioles' }],
  ]),
  ...make('white', 'f', [
    ['arboulastre', 'Arboulastre', 'a thick herb omelette with ginger and cheese', 2.5, 1, 3, { f: 'arboulastre' }],
    ['soupe-moustarde', 'Soupe en moustarde', 'eggs poached in oil, on toast with a mustard broth', 2.5, 1, 3, { f: 'moustarde' }],
    ['oeufs-perdus', 'Œufs perdus', 'eggs broken onto the hot embers, then brushed clean', 1.5, 0, 2, { f: 'perdus' }],
    ['angelot', 'Angelot', 'a small, rich, soft cheese', 2.5, 2, 3],
  ]),
  ...make('white', 'x', [
    ['bayd-masus', 'Bayd masus', 'eggs broken whole onto simmered celery and vinegar and left to set', 2.5, 1, 3],
    ['shiraz', 'Shiraz bi-buqul', 'strained soured milk with mint, celery leaf and walnuts', 2, 0, 3],
    ['hallum', 'Halum', 'white cheese from the brine, fried', 2.5, 1, 3],
  ]),

  // ---------------------------------------------------------------- from the garden
  ...make('greens', 'c', [
    ['roast-onions', 'Roast onions', 'baked in the embers till sweet', 0.75, 0, 1],
    ['pickled-cabbage', 'Pickled cabbage', 'cabbage soured in the crock all winter', 1, 0, 2, { s: 'wp' }],
    ['roast-earth-apples', 'Roast earth-apples', 'potatoes baked in the ashes and split, with butter and salt', 1, 0, 2],
    ['fried-earth-apples', 'Fried earth-apples', 'potatoes sliced and fried in dripping with rosemary', 1.5, 0, 3, { m: 1 }],
    ['love-apples-basil', 'Love-apples and basil', 'sliced tomatoes with oil, salt and basil', 1.5, 0, 3, { s: 's' }],
    ['roast-maize', 'Roast maize', 'ears of maize roasted in the husk', 1, 0, 2, { s: 'sa' }],
    ['beans-pot', 'Beans in the pot', 'beans baked slow with tomatoes and molasses', 1.5, 0, 2],
    ['peas-pod', 'Peas in the pod', 'young peas boiled whole and sucked from the pod', 1, 0, 2, { s: 'ps' }],
    ['radishes', 'Radishes and salt', 'pulled this morning, with butter', 0.5, 0, 2, { s: 'ps' }],
    ['chestnuts', 'Roast chestnuts', 'a hatful, hot from the pan', 1, 0, 2, { s: 'wa' }],
    ['stuffed-peppers', 'Stuffed peppers', 'sweet peppers filled with rice and herbs and baked', 2.5, 1, 3, { s: 'sa' }],
    ['roast-squash', 'Roast squash', 'squash roasted with honey and thyme', 1.5, 0, 3, { s: 'wa' }],
    ['buttered-roots', 'Buttered roots', 'carrots and parsnips boiled and tossed with butter and parsley', 1, 0, 3],
  ]),
  ...make('greens', 'e', [
    ['salat', 'Salat', 'a dozen herbs and flowers with oil, vinegar and salt', 1.5, 1, 3, { s: 'ps', f: 'salat' }],
    ['compost', 'Compost', 'roots, pears and cabbage pickled in honey, wine and mustard', 2.5, 1, 3, { s: 'wa', f: 'compost' }],
    ['buttered-worts', 'Buttered worts', 'greens boiled and tossed with butter, over bread', 1.5, 0, 2, { f: 'buttered wortes' }],
    ['benes-yfryed', 'Benes yfryed', 'beans boiled, then fried with onion and garlic', 1.5, 0, 2, { f: 'benes yfryed' }],
    ['spynoches', 'Spynoches yfryed', 'spinach parboiled and fried in oil', 1.5, 1, 3, { f: 'spynoches' }],
    ['frytour-pasternakes', 'Frytour of pasternakes', 'parsnips in ale batter, fried', 2, 1, 3, { f: 'pasternakes' }],
    ['ryse', 'Ryse of flesh', 'rice in broth and almond milk, coloured with saffron', 2.5, 2, 3, { m: 1, f: 'ryse of flessh' }],
  ]),
  ...make('greens', 'f', [
    ['courges', 'Courges frites', 'gourd sliced and fried with onions', 1.5, 0, 2, { f: 'courges' }],
    ['choux-lard', 'Choux au lard', 'cabbage hearts boiled long with bacon', 2, 0, 2, { m: 1, f: 'choulx' }],
    ['navets', 'Navets rissolés', 'turnips boiled, then browned in the pan', 1.5, 0, 2, { s: 'wa' }],
    ['riz-engoule', 'Riz engoulé', 'rice in milk and saffron, finished with rich meat broth', 2.5, 2, 3, { m: 1, f: 'ris engoule' }],
  ]),
  ...make('greens', 'x', [
    ['hummus-kasa', 'Hummus kasa', 'chickpeas pounded with sesame paste, vinegar, nuts and herbs', 2, 0, 3],
    ['badhinjan', 'Badhinjan mahshi', 'aubergine mashed with walnuts, vinegar and caraway', 2, 1, 3],
    ['lift', 'Lift mukhallal', 'turnips pickled in vinegar', 1, 0, 3],
    ['olives', 'Olives', 'a dish of green olives cured with thyme', 1, 0, 3],
    ['pan-greens', 'Pan-tossed greens', 'greens tossed in a hot pan with garlic and ginger', 1.5, 1, 3],
    ['aruzz', 'Aruzz mufalfal', 'rice cooked dry so every grain stands alone, with butter', 2, 0, 3],
    ['laymun', 'Laymun malih', 'lemons salted in the jar till soft', 1.5, 1, 3],
    ['himmas', 'Himmas', 'chickpeas boiled with cumin, sold hot', 1, 0, 2, { u: 'a bowl' }],
  ]),

  // ---------------------------------------------------------------- to finish
  ...make('sweet', 'c', [
    ['honey-cakes', 'Honey cakes', 'small cakes of flour and honey', 1.5, 0, 3, { u: 'three' }],
    ['baked-apples', 'Baked apples', 'apples baked soft with honey', 1, 0, 2, { s: 'wa' }],
    ['berries', 'Berries and cream', 'whatever the hedge gave today, with cream', 1.5, 0, 3, { s: 'sa' }],
    ['bread-pudding', 'Bread pudding', 'old bread, milk, eggs and raisins baked together', 1.5, 0, 3],
    ['fruit-nuts', 'Dried fruit and nuts', 'figs, raisins and hazelnuts in a dish', 2, 0, 3, { s: 'w' }],
    ['cacao-cakes', 'Cacao cakes', 'cacao ground with honey and vanilla, in small bitter cakes', 5, 2, 3, { u: 'two' }],
    ['maize-pudding', 'Maize pudding', 'ground maize boiled with milk and molasses', 1.5, 0, 2],
    ['pumpkin-tart', 'Pumpkin tart', 'squash, eggs and spice in a crust', 2.5, 1, 3, { s: 'wa' }],
  ]),
  ...make('sweet', 'e', [
    ['gingerbread', 'Gingerbread', 'breadcrumbs boiled in honey with ginger and pepper, pressed and sliced', 3, 1, 3, { f: 'gyngerbrede' }],
    ['payn-perdu', 'Payn perdu', 'bread dipped in egg yolk, fried in butter and sugared', 2.5, 1, 3, { f: 'payn pur-dew' }],
    ['pokerounce', 'Pokerounce', 'toast spread with hot spiced honey and pine nuts', 3, 2, 3, { f: 'pokerounce' }],
    ['wardens', 'Wardens in syrup', 'hard pears stewed red in wine with cinnamon', 3, 1, 3, { s: 'wa', f: 'wardonys' }],
    ['apple-muse', 'Apple muse', 'apples stewed to a pulp with almond milk and honey', 2, 1, 3, { s: 'wa', f: 'apple muse' }],
    ['daryols', 'Daryols', 'small custard tarts with cream and saffron', 3, 2, 3, { u: 'two', f: 'daryols' }],
    ['sambocade', 'Sambocade', 'a curd cheese tart scented with elderflowers', 3.5, 2, 3, { s: 'ps', f: 'sambocade' }],
    ['rosee', 'Rosee', 'an almond milk pudding coloured and scented with rose petals', 4, 2, 3, { s: 's', f: 'rosee' }],
    ['apple-fritters', 'Frytour of apples', 'apple slices in ale batter, fried and sugared', 2.5, 1, 3, { f: 'frytour' }],
    ['cryspes', 'Cryspes', 'batter run through the fingers into hot oil; crisp, with sugar', 2.5, 1, 3, { f: 'cryspes' }],
    ['leche-lumbard', 'Leche lumbard', 'dates pounded with wine and spice, set hard and sliced', 5, 3, 3, { f: 'leche lumbard' }],
    ['strawberye', 'Strawberye', 'strawberries washed in wine and stewed with almond milk', 3.5, 2, 3, { s: 's', f: 'strawberye' }],
    ['doucets', 'Doucets', 'tarts of cream, eggs, honey and saffron', 3, 2, 3, { u: 'two', f: 'doucetes' }],
    ['wafers', 'Wafers', 'thin and crisp from the irons', 2, 1, 3, { u: 'six', f: 'waffres' }],
    ['comfits', 'Comfits', 'seeds of anise and caraway coated in sugar, to settle the stomach', 4, 2, 3, { u: 'a spoonful' }],
  ]),
  ...make('sweet', 'f', [
    ['flaons', 'Flaons', 'open custard tarts', 3, 1, 3, { u: 'two', f: 'flaons' }],
    ['tostees', 'Tostées dorées', 'toast dipped in beaten yolk, fried and sugared', 2.5, 1, 3, { f: 'tostees dorees' }],
    ['taillis', 'Taillis', 'figs, raisins and bread boiled thick in almond milk and sliced cold', 3, 1, 3, { f: 'taillis' }],
    ['gaufres', 'Gaufres', 'wafers from the iron, some with cheese inside', 2, 1, 3, { u: 'four', f: 'gauffres' }],
    ['cotignac', 'Cotignac', 'quince paste with honey, cut in squares', 4, 2, 3, { s: 'wa', f: 'cotignac' }],
    ['lait-larde', 'Lait lardé', 'milk set with egg and bits of bacon, pressed, sliced and fried', 3, 2, 3, { m: 1, f: 'lait larde' }],
    ['nieules', 'Nieules', 'thin, crisp biscuits that snap', 2, 1, 3, { u: 'six' }],
    ['crespes', 'Crespes', 'thin pancakes fried in butter, with sugar', 2, 1, 3, { u: 'three', f: 'crespes' }],
  ]),
  ...make('sweet', 'x', [
    ['lawzinaj', 'Lawzinaj', 'almond paste wrapped in thin pastry and soaked in rose syrup', 5, 2, 3, { u: 'three' }],
    ['qataif', 'Qataif', 'small pancakes folded over nuts and sugar, fried and dipped in syrup', 3.5, 1, 3, { u: 'three' }],
    ['khushkananaj', 'Khushkananaj', 'dry crescent biscuits filled with almond and rosewater', 3, 1, 3, { u: 'three' }],
    ['halwa', 'Halwa', 'sesame and honey beaten to a dense sweet', 3, 0, 3],
    ['zalabiya', 'Zalabiya', 'batter fried in lattices and drowned in honey', 2.5, 0, 3],
    ['candied-ginger', 'Candied ginger', 'ginger root boiled in sugar till it bites and soothes at once', 4, 2, 3],
    ['faludhaj', 'Faludhaj', 'almonds and sugar cooked to a soft, clear sweet', 4, 2, 3],
    ['rutab', 'Rutab mu’assal', 'dates with an almond in place of the stone, kept in honey', 3, 1, 3, { u: 'six' }],
    ['shir-berenj', 'Shir berenj', 'rice boiled soft in sweet milk with cardamom', 2.5, 1, 3, { u: 'a bowl' }],
    ['sesame-brittle', 'Sesame brittle', 'sesame seeds set hard in honey', 1.5, 0, 3],
  ]),
]

/** The same dish under two names (its English and its French one, mostly): a menu has only one of each. */
const TWINS: string[][] = [
  ['payn-perdu', 'tostees'],
  ['erbolate', 'arboulastre'],
  ['white-porray', 'poree-blanche'],
  ['clarrey', 'piment'],
  ['daryols', 'doucets', 'flaons'],
  ['wafers', 'gaufres'],
  ['cryspes', 'crespes'],
  ['eels-sorre', 'soringue'],
  ['halwa', 'sesame-brittle'],
]
/** The other names a dish goes by here. */
export const twinsOf = (id: string) => TWINS.find((t) => t.includes(id))?.filter((x) => x !== id) ?? []

const BY_ID = new Map(DISHES.map((d) => [d.id, d]))
export const dishById = (id: string) => BY_ID.get(id)
