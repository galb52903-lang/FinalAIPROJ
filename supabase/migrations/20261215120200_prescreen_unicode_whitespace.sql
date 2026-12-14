-- Circlo migration 10: the prescreen collapses whitespace with an explicit character list, not '\s'.
-- In Postgres 16 the regex class \s matches Unicode spaces above U+07FF inconsistently (chr(5760) collapsed
-- in one case and not in another), so a keyword split by such a character could slip through.
--
-- Characters collapsed to one space (inside a bracket expression, all literal):
--   U+0020 space, U+0009 tab, U+000A LF, U+000D CR, U+000C FF, U+000B VT (written chr(11): Postgres
--   escape strings have no \v escape, E'\v' would be the letter v and corrupt the text),
--   U+00A0 no-break space, U+1680 ogham space mark, U+2000..U+200A (en quad .. hair space),
--   U+2028 line separator, U+2029 paragraph separator, U+202F narrow no-break space,
--   U+205F medium mathematical space, U+3000 ideographic space, U+FEFF zero width no-break space / BOM.
-- Same keyword list as migration 2; grants and search_path unchanged (create or replace keeps them).
create or replace function public.listing_text_needs_review(p_text text) returns boolean
language sql immutable set search_path = '' as $$
  select regexp_replace(
           coalesce(lower(p_text), ''),
           '[' || E' \t\n\r\f' || chr(11) || chr(160) || chr(5760) || chr(8192) || chr(8193) || chr(8194)
             || chr(8195) || chr(8196) || chr(8197) || chr(8198) || chr(8199) || chr(8200) || chr(8201)
             || chr(8202) || chr(8232) || chr(8233) || chr(8239) || chr(8287) || chr(12288) || chr(65279)
             || ']+',
           ' ', 'g') ~ (
    '(^|[^a-z0-9])('
    || 'solvent|thinner|acetone|chemical|acid|caustic|bleach'
    || '|drum|drums|tote of|unknown liquid|barrel'
    || '|battery|batteries|lithium|lead-acid'
    || '|fluorescent|mercury|cfl|thermostat'
    || '|aerosol|spray can'
    || '|pesticide|herbicide|insecticide'
    || '|asbestos|vermiculite|9x9 tile|popcorn ceiling'
    || '|lead paint|creosote|railroad tie|cca treated'
    || '|oily|used oil|contaminated|sludge'
    || '|medical waste|sharps|syringe'
    || '|monitor|crt|circuit board|e-waste'
    || ')s?([^a-z0-9]|$)')
$$;
