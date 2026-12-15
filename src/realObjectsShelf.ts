import { metObject, smithsonianObject, type RealObject } from './realObjects'

/**
 * The shelf: about a hundred real objects picked by hand as props for a made-up world, shown by
 * “Find a real object” before anything is typed. Only what says which object it is is kept here (a
 * museum's number for it, its name, where and when it is from, the place of its picture): the
 * pictures stay on the museums' servers until a GM picks one, and one that has gone since just
 * isn't shown. All of it is from The Met's open-access collection and Smithsonian 3D, both CC0.
 */

export const SHELVES = [
  ['arms', 'Arms and armour'],
  ['jewels', 'Jewels and treasure'],
  ['table', 'The table'],
  ['tools', 'Keys, locks and tools'],
  ['writing', 'Books and games'],
  ['music', 'Music'],
  ['strange', 'Strange things'],
  ['home', 'Hearth and hall'],
  ['bones', 'Bones and shells'],
] as const

export type Shelf = (typeof SHELVES)[number][0]

/** The Met: shelf, object number, title, where and when, its picture under CRDImages. */
const MET: [Shelf, number, string, string, string][] = [
  ['arms', 27458, 'Sword', 'Western European (possibly Italian), ca. 1450', 'aa/web-large/LC-14_25_1096-002.jpg'],
  ['arms', 23367, 'Sword', 'Western European, ca. 1400', 'aa/web-large/DT759.jpg'],
  ['arms', 32684, 'Dagger', 'French, late 15th century', 'aa/web-large/sf26-145-43s1.jpg'],
  ['arms', 24299, 'Dagger', 'Turkish, grip and blade, 16th century; guard, hallmarked for 1774–89', 'aa/web-large/DP159260.jpg'],
  ['arms', 24667, 'Helmet', 'German, ca. 1535', 'aa/web-large/38.128.1_116242_May2015.jpg'],
  ['arms', 32641, 'Helmet', 'Central Asian or Russian, Blue Horde, probably ca. 1342–57', 'aa/web-large/DP157684.jpg'],
  ['arms', 24296, 'Shield', 'Turkish or Mamluk, late 15th century', 'aa/web-large/DP153423.jpg'],
  ['arms', 24693, 'Shield', 'Italian, probably Bologna, ca. 1535', 'aa/web-large/LC-42_50_16-030.jpg'],
  ['arms', 35855, 'Armor', 'German, Augsburg, ca. 1525 and later', 'aa/web-large/DP-36185-003.jpg'],
  ['arms', 23336, 'Crossbow', 'Central European, possibly Austria, ca. 1425–75', 'aa/web-large/DP282473.jpg'],
  ['arms', 33742, 'Six Crossbow Bolts', 'Central European, possibly German, early 16th century; 14.25.1576g, probably 17th or 18th century', 'aa/web-large/DP294073.jpg'],
  ['arms', 33836, 'Mace', 'possibly French, late 15th century', 'aa/web-large/LC-14_25_1320-005.jpg'],
  ['arms', 845840, 'Halberd', 'Swiss, ca. 1400', 'aa/web-large/LC-2020_251-002.jpg'],
  ['arms', 23263, 'Mitten Gauntlet', 'Italian, Milan, late 15th century', 'aa/web-large/sfeah29-158-228CRs2a.jpg'],
  ['arms', 32889, 'Pair of Rowel Spurs', 'possibly French, late 13th–first half 14th century', 'aa/web-large/LC-23_192_12_13-001.jpg'],
  ['arms', 32139, 'Composite Bow with Forty Arrows', 'Turkish, A.H. 1132/ 1719–20 CE', 'aa/web-large/DP165527.jpg'],
  ['arms', 634458, 'Quiver Decorated with the Eight Auspicious Symbols', 'Tibetan or Mongolian, 14th–16th century', 'aa/web-large/DP320617.jpg'],
  ['arms', 22757, 'Horse Armor Probably Made for Count Antonio IV Collalto (1548–1620)', 'Italian, probably Brescia, ca. 1580–90 and later', 'aa/web-large/DP-12882-001.jpg'],
  ['arms', 25402, 'Saddle', 'Italian, Milan, ca. 1570–80', 'aa/web-large/DP108781.jpg'],
  ['jewels', 466656, 'Gold Neck Ring', 'East Germanic, 5th century', 'md/web-large/DP30249.jpg'],
  ['jewels', 465925, 'Gold Signet Ring of Michael Zorianos', 'Byzantine, ca. 1300', 'md/web-large/LC_18_145_42_s9.jpg'],
  ['jewels', 465119, 'Brooch', 'Ottonian, ca. 970–1030', 'md/web-large/sf17-191-7s3.jpg'],
  ['jewels', 468439, 'Disk Brooch', 'Vendel, 600–650', 'md/web-large/dp30622.jpg'],
  ['jewels', 242826, 'Gold necklace', 'Greek, 5th century BCE', 'gr/web-large/DP-39076-001.jpg'],
  ['jewels', 468569, 'Seal Matrix and Impression', 'French, 15th century', 'md/web-large/sf60-55-82abs1.jpg'],
  ['jewels', 476944, 'Purse', 'French, 1400s', 'md/web-large/DP133017.jpg'],
  ['jewels', 466162, 'Belt Buckle', 'Visigothic, 550–600', 'md/web-large/DP30096.jpg'],
  ['jewels', 466158, 'Pendant', 'Anglo-Saxon, early 600s', 'md/web-large/DP30217.jpg'],
  ['jewels', 464334, 'Arm Reliquary', 'French, 13th century, with 15th century additions', 'md/web-large/DP240172.jpg'],
  ['jewels', 471296, 'Shoe Reliquary', 'French or Swiss, ca. 1350–1400', 'cl/web-large/cdi47-101-65s1.jpg'],
  ['jewels', 464811, 'Gold Coin of the Parisii', 'Celtic, last quarter 2nd century BCE', 'md/web-large/DP-16303-001.jpg'],
  ['table', 474435, 'Chalice', 'German, ca. 1230–50', 'cl/web-large/DP366852.jpg'],
  ['table', 471287, 'Aquamanile in the Form of a Dragon', 'North German, ca. 1200', 'cl/web-large/DP123973.jpg'],
  ['table', 468634, 'Aquamanile in the Form of a Unicorn', 'German, ca. 1425–50', 'md/web-large/DP123978.jpg'],
  ['table', 464506, 'Ewer', 'Bohemian, ca. 1350–80 (ewer); ca. 1400 (mounts)', 'md/web-large/DP111241.jpg'],
  ['table', 8243, 'Tankard', 'American, 1725–50', 'ad/web-large/DP104486.jpg'],
  ['table', 468980, 'Glass Drinking Horn', 'Langobardic (?), 575–625', 'md/web-large/dp30498.jpg'],
  ['table', 651289, 'Green Glazed Jug', 'British, 14th century', 'cl/web-large/DP339531.jpg'],
  ['table', 471558, 'Drinking Bowl', 'British, second half 15th century', 'cl/web-large/cdi55-25s1.jpg'],
  ['table', 468256, 'Spoon', 'French, 15th century', 'md/web-large/DP364501.jpg'],
  ['table', 452779, 'Cauldron', 'mid-15th century', 'is/web-large/DP246492.jpg'],
  ['table', 471832, 'Candlestick', 'German, 15th century', 'cl/web-large/cdi57-135.jpg'],
  ['tools', 468844, 'Key', 'German, 15th century', 'md/web-large/sf87-11-533s1.jpg'],
  ['tools', 471579, 'Lock', 'European, 15th–16th century', 'cl/web-large/cdi55-61-1a-f.jpg'],
  ['tools', 468620, 'Casket', 'German, late 14th century', 'md/web-large/sf63-7s7.jpg'],
  ['tools', 468508, 'Coffret', 'European, 15th–16th century', 'cl/web-large/sf55-76-4abs1.jpg'],
  ['tools', 449735, 'Lantern', '9th–10th century', 'is/web-large/sf40-170-39a.jpg'],
  ['tools', 202374, 'Hourglass', '18th century', 'es/web-large/170299.jpg'],
  ['tools', 923639, 'Astrolabe', 'German or Italian, 1462', 'cl/web-large/DP-41678-001.jpg'],
  ['tools', 188849, 'Portable diptych sundial', 'ca. 1598', 'es/web-large/DP102317.jpg'],
  ['tools', 471615, 'Scissors', 'Western European, 15th or 16th century', 'cl/web-large/cdi55-61-43.jpg'],
  ['tools', 817378, 'Double-Sided Mortar and Pestle', '17th century', 'is/web-large/LC-2018_858a1.jpg'],
  ['tools', 478383, 'Steelyard Rod with Weight and Hooks', 'Byzantine, 5th–7th century', 'md/web-large/TR284-2008s1.jpg'],
  ['tools', 449344, 'Oil Lamp', '9th century', 'is/web-large/DP246007.jpg'],
  ['writing', 468941, 'Book of Hours', 'French, 1518–21', 'md/web-large/LC_89_27_4_s19.jpg'],
  ['writing', 469041, 'Manuscript Leaf', 'Italian, 14th century', 'md/web-large/DP-15006-001.jpg'],
  ['writing', 475513, 'The Cloisters Playing Cards', 'South Netherlandish, ca. 1475–80', 'cl/web-large/DP354611.jpg'],
  ['writing', 475526, 'King of Horns, from The Cloisters Playing Cards', 'South Netherlandish, ca. 1475–80', 'cl/web-large/DP354503.jpg'],
  ['writing', 479682, 'Queen Chess Piece', 'Scandinavian, 13th century', 'md/web-large/DP285164.jpg'],
  ['writing', 452038, 'Chess Piece, Knight', '8th–10th century', 'is/web-large/DP303335.jpg'],
  ['writing', 471852, 'Writing Tablet', 'British, 14th century', 'cl/web-large/cdi66-211abs1.jpg'],
  ['writing', 460871, 'Inkwell', 'Italian, Veneto (Verona?), late 16th century', 'rl/web-large/SF-1975-1-1372.jpg'],
  ['writing', 448906, 'Bookbinding', 'first half 14th century', 'is/web-large/sf33-14a.jpg'],
  ['writing', 449310, 'Dice', '9th–10th century', 'is/web-large/38.40.96center(2).jpg'],
  ['writing', 452894, 'Talismanic Scroll', '11th century', 'is/web-large/DP119749.jpg'],
  ['music', 503357, 'Lute', 'Italian, late 16th century', 'mi/web-large/DP168843.jpg'],
  ['music', 501646, 'Hurdy-Gurdy', 'French, second half 18th century', 'mi/web-large/MI19.jpg'],
  ['music', 21967, 'Oliphant (Hunting Horn)', 'possibly southern Italian, ca. 1200', 'aa/web-large/LC-04_3_178-007.jpg'],
  ['music', 640179, 'Refectory Bell', 'German, 13th century', 'cl/web-large/DP322020.jpg'],
  ['music', 546194, 'Arched Harp (shoulder harp)', 'ca. 1386–1300 BCE', 'eg/web-large/DP302724.jpg'],
  ['music', 501474, 'Great Highland Bagpipe/ Piob Mhór', 'Scottish', 'mi/web-large/Trinidad TR.56.2010 89.4.863 GHB full.jpg'],
  ['strange', 552978, 'Cobra amulet', '400–30 BCE', 'eg/web-large/89.2.340_acc.jpg'],
  ['strange', 548367, 'Hand Amulet', 'ca. 2465–2100 BCE', 'eg/web-large/chrDP109378.jpg'],
  ['strange', 22739, 'Mask', 'Japanese, dated 1745', 'aa/web-large/LC-19_115_2-002.jpg'],
  ['strange', 324147, 'Eye idol', 'ca. 3700–3500 BCE', 'an/web-large/DP224742.jpg'],
  ['strange', 471733, 'Box with Unicorn', 'Northern European, 15th century', 'cl/web-large/cdi55-194s1.jpg'],
  ['strange', 467642, 'The Unicorn Rests in a Garden (from the Unicorn Tapestries)', 'French (cartoon)/South Netherlandish (woven), 1495–1505', 'cl/web-large/DP118991.jpg'],
  ['strange', 471062, 'Dragon', 'Spanish, after 1200', 'cl/web-large/DP-41927-001.jpg'],
  ['strange', 923853, 'Griffin Protome', 'Greek, ca. mid-7th century BCE - early 6th century BCE', 'gr/web-large/DP-40784-001.jpg'],
  ['strange', 248153, 'Bronze mirror', 'Etruscan, ca. 350 BCE', 'gr/web-large/DP21041.jpg'],
  ['strange', 464340, 'Censer', 'Swiss, before 1477', 'md/web-large/DP-40084-001.jpg'],
  ['strange', 473470, 'Pilgrim\'s Badge of the Shrine of St. Thomas Becket at Canterbury', 'British, 1350–1400', 'md/web-large/DP102093.JPG'],
  ['strange', 545740, 'Apotropaic Wand', 'ca. 1981–1640 B.C.', 'eg/web-large/30.8.218_EGDP011959.jpg'],
  ['home', 479495, 'The Falcon\'s Bath', 'South Netherlandish, ca. 1400–1415', 'cl/web-large/DP287762.jpg'],
  ['home', 468561, 'Tapestry with Armorial Bearings and Badges of John, Lord Dynham', 'South Netherlandish, ca. 1488–1501', 'cl/web-large/DT345346.jpg'],
  ['home', 467916, 'Stained Glass Panel', 'South Netherlandish, 15th century', 'md/web-large/cdi41-170-78.jpg'],
  ['home', 25655, 'Banner', 'Dutch, dated 1652', 'aa/web-large/12908.jpg'],
  ['home', 464261, 'Comb', 'North French or Netherlandish, late 15th or early 16th century', 'md/web-large/DP268286.jpg'],
  ['home', 190791, 'Cradle', '16th–17th century', 'es/web-large/4454.jpg'],
  ['home', 443612, 'Hat', '3rd–5th century or later', 'is/web-large/AR86.jpg'],
]

/** Smithsonian 3D: shelf, model id, title. */
const SI: [Shelf, string, string][] = [
  ['table', '547c78d1-620b-40c4-982e-01928870fef4', 'Kylix'],
  ['table', '48cbf553-df1a-47ce-9ceb-082905bda773', 'Cast iron hanging kettle cauldron'],
  ['table', 'd8c64b96-4ebc-11ea-b77f-2e728ce88125', 'Beaker-shaped vase, from a five-piece garniture'],
  ['table', '82adf5d6-5ec4-46cc-9e68-6a4d7c5ea824', 'Stoneware jug created by Thomas Commeraw'],
  ['table', '79da3e3f-3ad7-41de-8956-e891d88a3c5f', 'Colonoware pot from Cooper River, Charleston County, SC'],
  ['strange', '88de08dd-b8ab-470a-b987-ed6fe35def04', 'Figure of a Dancer'],
  ['strange', '638268cf-4dc1-42fc-826b-936a62fd4ff6', 'Poor Cupid'],
  ['strange', 'd8c62be8-4ebc-11ea-b77f-2e728ce88125', 'Buddha draped in robes portraying the Realms of Desire'],
  ['strange', '7f2659ba-2953-47a5-9358-921da9b0ce16', 'Life Cast of Left Forearm and Hand (fragment, study for "Greek Slave")'],
  ['home', '2632d078-a354-412c-825e-e70d2f546793', 'Armchair with slip seat'],
  ['home', '57d30b85-3549-40dc-99c3-255249867462', 'Side Chair'],
  ['home', 'dc9e437b-461d-4248-86f8-4e55429f2363', 'Panel for a cabinet door'],
  ['home', '80c485f9-c7db-4d46-aa1c-a57565cd7baf', 'Cowbell'],
  ['bones', 'd8c623be-4ebc-11ea-b77f-2e728ce88125', 'Triceratops horridus Marsh, 1889'],
  ['bones', '391660da-7c49-499c-91f5-88a298686c09', 'Archaeopteryx siemensii Dames'],
  ['bones', 'c3a1b002-84cd-462f-841d-109dc4aeea36', 'Tusk'],
  ['bones', '0a1df69e-819b-479c-ac92-8ee550ee862d', 'Pongo pygmaeus: cranium'],
  ['bones', 'fcc69841-d8be-4103-be0f-143e374c9ce6', 'White-tailed Deer: Skull and Mandible'],
  ['bones', 'e4f2f155-de31-4b46-b769-2783571f86e2', 'Venus Comb Murex, Venus comb shell'],
  ['bones', '701a39f3-c97a-4951-9de4-1125229eb703', 'Tridacna (Flodacna) squamosa'],
]

export interface ShelfObject extends RealObject {
  shelf: Shelf
}

/** Everything on the shelf, in the order it is shown. */
export const SHELF: ShelfObject[] = [
  ...MET.map(([shelf, id, title, line, file]) => ({ shelf, object: metObject(String(id), title, file, line) })),
  ...SI.map(([shelf, id, title]) => ({ shelf, object: smithsonianObject(id, title) })),
].flatMap(({ shelf, object }) => (object ? [{ ...object, shelf }] : []))

export const onShelf = (shelf: Shelf) => SHELF.filter((o) => o.shelf === shelf)
