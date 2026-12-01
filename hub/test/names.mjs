// People's names in either order (hub/js/names.js) in Node: "Hickel, Jason" and "Jason Hickel" found both ways.
//   node test/names.mjs
import { nameForms, findableNames, personKey, authorsKey, peopleOf } from '../js/names.js';
import { parse, found } from '../js/find.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const has = (field, ...forms) => { const f = nameForms(field); return forms.every((x) => f.includes(x)); };

check(eq(nameForms('Hickel, Jason'), ['Hickel, Jason', 'Jason Hickel']), `"Hickel, Jason" is also "Jason Hickel" (${nameForms('Hickel, Jason')})`);
check(eq(nameForms('Jason Hickel'), ['Jason Hickel', 'Hickel, Jason']), `"Jason Hickel" is also "Hickel, Jason" (${nameForms('Jason Hickel')})`);
check(nameForms('Hickel, Jason')[0] === 'Hickel, Jason' && nameForms('  Hickel ,  Jason ')[0] === 'Hickel , Jason', 'the field as written comes first, its spaces only made one');
check(eq(nameForms('Plato'), ['Plato']) && eq(nameForms(''), []) && eq(nameForms(null), []), 'one word is only itself; nothing is nothing');
check(has('Ursula K. Le Guin', 'Le Guin, Ursula K.') && has('Le Guin, Ursula K.', 'Ursula K. Le Guin'), 'a particle stays with the surname, and two words on each side of a comma are still one person');
check(has('Ludwig van Beethoven', 'van Beethoven, Ludwig') && has('Gabriel García Márquez', 'Márquez, Gabriel García'), 'particles; a double surname with no particle is read as the last word (the other order is still found as keywords)');
check(has('Martin Luther King Jr.', 'King, Martin Luther, Jr.') && has('King, Martin Luther, Jr.', 'Martin Luther King Jr.') && has('King, Martin Luther Jr.', 'Martin Luther King Jr.'), 'a suffix stays a suffix, either way, with or without its own comma');
check(has('Hickel, Jason; Kallis, Giorgos', 'Jason Hickel', 'Giorgos Kallis'), 'several people cut at ";"');
check(has('Jason Hickel and Giorgos Kallis', 'Hickel, Jason', 'Kallis, Giorgos') && has('Hickel, Jason & Kallis, Giorgos', 'Jason Hickel', 'Giorgos Kallis'), 'and at " and " and " & "');
check(has('Hickel, Jason, Kallis, Giorgos', 'Jason Hickel', 'Giorgos Kallis'), 'surname, given names in pairs');
check(has('Jason Hickel, Giorgos Kallis', 'Hickel, Jason', 'Kallis, Giorgos'), 'full names joined with ", " (as the hub joins an EPUB\'s creators) are people each');
check(has('Jason Hickel, Giorgos Kallis, Ana Ruiz', 'Hickel, Jason', 'Ruiz, Ana'), 'three full names joined with ", "');
check(peopleOf('a; '.repeat(100)).length <= 12, 'at most twelve people read from a field');

// Found either way, through the search's own rules (js/find.js): as a string, which ranks first.
const hay = (s) => findableNames(s);
check(found(parse('jason hickel'), hay('Hickel, Jason')) === 2, '"jason hickel" found as typed in "Hickel, Jason"');
check(found(parse('hickel, jason'), hay('Jason Hickel')) === 4, '"hickel, jason" (two terms) found, each as typed, in "Jason Hickel"');
check(found(parse('jason hickel'), hay('Jason Hickel')) === 2 && found(parse('hickel jason'), hay('Jason Hickel')) === 2, 'and as written, either order ("hickel jason", a catalogue\'s way, as a string too)');
check(found(parse('giorgos kallis'), hay('Hickel, Jason, Kallis, Giorgos')) === 2, 'the second of a pair found as typed');
check(findableNames('Hickel, Jason') === findableNames('Hickel, Jason') && findableNames('') === '', 'made once and kept; nothing for nothing');

// One person, however written.
check(personKey('Hickel, Jason') === personKey('Jason Hickel') && personKey('HICKEL, Jason') === personKey('jason hickel'), 'one key for both orders and any case');
check(personKey('Márquez, Gabriel García') === personKey('Gabriel Garcia Marquez'), 'marks on letters aside');
check(personKey('Jason Hickel') !== personKey('Giorgos Kallis') && personKey('King, Martin Luther, Jr.') === personKey('Martin Luther King Jr.'), 'two people two keys; a suffix kept in the key');
check(authorsKey('Hickel, Jason; Kallis, Giorgos') === authorsKey('Giorgos Kallis and Jason Hickel'), 'a field of several, in any order and either way of writing, one key');
check(authorsKey('Hickel, Jason') === authorsKey('Jason Hickel') && authorsKey('') === '', 'one author');
check(authorsKey('Jason Hickel, Giorgos Kallis') !== authorsKey('Jason Hickel'), 'a field of two is not the one of them');

console.log(`${n - bad} of ${n} passed`);
process.exit(bad ? 1 : 0);
