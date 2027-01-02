/**
 * The everyday words of family (CAMPAIGN-3, WORLDBUILDING-5): “mother of”, “Sister of”, “is married
 * to”, “wife of”, in any case, read as the family tree reads them, and how each reads from the other
 * page. Plain sums, no React; the tree, the Relationships box and a Family page's members use them.
 */

/** What a tie says the page it is written on is to the other: their parent, child, partner or sibling, or further back or further on than that. */
export type FamilyTie = 'parent' | 'child' | 'partner' | 'sibling' | 'ancestor' | 'descendant'

const tidy = (kind: string) =>
  kind
    .trim()
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^(?:(?:is|was|the|a|an|her|his|their) )+/, '')
    .replace(/^(?:(?:eldest|elder|oldest|younger|youngest|only|first|second|third|twin|adopted|half-|step-|half|step)\s?)+(?=[a-z]+ (?:of|to)$)/, '')

const PARENT = /^(?:parent|mother|father|mum|mom|mam|dad|ma|pa) of$/
const CHILD = /^(?:child|son|daughter|sons?|offspring|kid|issue) of$/
const PARTNER = /^(?:married to|wed to|wedded to|partner of|partner to|husband of|wife of|spouse of|consort of|husband to|wife to|spouse to|consort to)$/
const SIBLING = /^(?:sibling of|brother of|sister of|brother to|sister to|twin of|twin to|sibling to)$/
/** Family too (HISTORY-31), any number of generations apart: the tree draws it as a broken line, never as a parent. */
const ANCESTOR = /^(?:distant |direct )?ancestor (?:of|to)$/
const DESCENDANT = /^(?:distant |direct )?(?:descendant of|descended from)$/

/** The family tie a relationship's words name, if they name one. */
export function familyTie(kind: string): FamilyTie | undefined {
  const k = tidy(kind)
  if (PARENT.test(k)) return 'parent'
  if (CHILD.test(k)) return 'child'
  if (PARTNER.test(k)) return 'partner'
  if (SIBLING.test(k)) return 'sibling'
  if (ANCESTOR.test(k)) return 'ancestor'
  if (DESCENDANT.test(k)) return 'descendant'
  return undefined
}

/**
 * How a relationship's words read from the other page, for words the common list doesn't hold:
 * “mother of” is “child of” there, “nephew of” is “aunt or uncle of”. Undefined when nobody can
 * say (a tie in the writer's own words), so the page says it the plain way round.
 */
const OTHER_SIDE: [RegExp, string][] = [
  [PARENT, 'child of'],
  [CHILD, 'parent of'],
  [PARTNER, 'married to'],
  [SIBLING, 'sibling of'],
  [/^cousin (?:of|to)$/, 'cousin of'],
  [/^(?:aunt|uncle) (?:of|to)$/, 'niece or nephew of'],
  [/^(?:niece|nephew) (?:of|to)$/, 'aunt or uncle of'],
  [/^(?:grandparent|grandmother|grandfather|grandma|grandpa|granny) of$/, 'grandchild of'],
  [/^(?:grandchild|granddaughter|grandson) of$/, 'grandparent of'],
  [/^(?:great-? ?grandmother|great-? ?grandfather|great-? ?grandparent) of$/, 'great-grandchild of'],
  [/^(?:godparent|godmother|godfather) of$/, 'godchild of'],
  [/^(?:godchild|goddaughter|godson) of$/, 'godparent of'],
  [ANCESTOR, 'descendant of'],
  [DESCENDANT, 'ancestor of'],
  [/^heir (?:of|to)$/, 'has as heir'],
  [/^(?:widow|widower) of$/, 'was married to'],
  [/^(?:betrothed|engaged) to$/, 'betrothed to'],
  [/^(?:fiance|fiancee|fiancé|fiancée) of$/, 'betrothed to'],
  [/^in-law of$/, 'in-law of'],
  [/^(?:mother|father|parent)-in-law of$/, 'child-in-law of'],
  [/^(?:son|daughter|child)-in-law of$/, 'parent-in-law of'],
  [/^(?:brother|sister|sibling)-in-law (?:of|to)$/, 'sibling-in-law of'],
  [/^(?:stepmother|stepfather|stepparent) of$/, 'stepchild of'],
  [/^(?:stepson|stepdaughter|stepchild) of$/, 'stepparent of'],
  [/^(?:foster (?:mother|father|parent)) of$/, 'foster child of'],
  [/^raised by$/, 'raised'],
  [/^raised$/, 'raised by'],
  [/^(?:kin|kinsman|kinswoman|relative|related) (?:of|to)$/, 'kin of'],
]

export function familyOtherSide(kind: string): string | undefined {
  const raw = kind.trim().toLowerCase().replace(/\s+/g, ' ').replace(/^(?:is|was) /, '')
  for (const [re, other] of OTHER_SIDE) if (re.test(raw) || re.test(tidy(kind))) return other
  return undefined
}
