export const passwordMinLength = 10;
export const passwordMaxLength = 128;

export const passwordRules = [
  { label: 'Entre 10 y 128 caracteres', test: value => value.length >= passwordMinLength && value.length <= passwordMaxLength },
  { label: 'Una mayúscula', test: value => /\p{Lu}/u.test(value) },
  { label: 'Una minúscula', test: value => /\p{Ll}/u.test(value) },
  { label: 'Un número', test: value => /\p{Nd}/u.test(value) },
  { label: 'Un símbolo, como ! o #', test: value => /[\p{P}\p{S}]/u.test(value) }
];
