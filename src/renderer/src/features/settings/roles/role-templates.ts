// Starter role templates shared between the empty-state picker and Settings › Roles.

const starters = ['editor', 'copywriter', 'researcher', 'proofreader', 'translator'] as const
export type RoleStarterTemplateKey = (typeof starters)[number]

export interface RoleStarterTemplate {
  key: RoleStarterTemplateKey
  slug: string
  titleKey: `roles.templates.${RoleStarterTemplateKey}.title`
  descriptionKey: `roles.templates.${RoleStarterTemplateKey}.description`
  instructionsKey: `roles.templates.${RoleStarterTemplateKey}.instructions`
}

export const ROLE_STARTER_TEMPLATES = starters.map((key): RoleStarterTemplate => ({
  key,
  slug: key,
  titleKey: `roles.templates.${key}.title`,
  descriptionKey: `roles.templates.${key}.description`,
  instructionsKey: `roles.templates.${key}.instructions`,
}))

export const ROLE_EDITOR_ITEM_NEW = 'new'
export const ROLE_EDITOR_ITEM_TEMPLATE_PREFIX = 'template:'
export const ROLE_EDITOR_ITEM_EDIT_PREFIX = 'edit:'
export const ROLE_EDITOR_ITEM_COPY_PREFIX = 'copy:'

export function roleTemplateItem(key: RoleStarterTemplateKey): string {
  return `${ROLE_EDITOR_ITEM_TEMPLATE_PREFIX}${key}`
}

export function roleEditItem(slug: string): string {
  return `${ROLE_EDITOR_ITEM_EDIT_PREFIX}${slug}`
}

export function roleCopyItem(ref: string): string {
  return `${ROLE_EDITOR_ITEM_COPY_PREFIX}${ref}`
}
