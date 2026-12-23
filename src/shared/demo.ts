import type { FamilyProject, Gender, Person, Union } from './types';
import { SCHEMA_VERSION } from './types';
import { newId } from './model';

const SEED_TIME = '2025-01-01T10:00:00.000Z';

function p(
  id: string,
  givenName: string,
  familyName: string,
  gender: Gender,
  deceased: boolean,
  birthDate: string,
  deathDate: string,
  birthPlace: string,
  occupation: string,
  notes = '',
  deathPlace = '',
): Person {
  return {
    id,
    givenName,
    familyName,
    gender,
    deceased,
    birthDate,
    deathDate,
    birthPlace,
    deathPlace,
    occupation,
    notes,
    photo: '',
    createdAt: SEED_TIME,
  };
}

function u(id: string, partners: string[], children: string[]): Union {
  return { id, partners, children, createdAt: SEED_TIME };
}

export const DEMO_PROJECT_NAME = 'The Marchetti–Novák Family (demo)';
export const DEMO_PROJECT_DESCRIPTION =
  'Four generations, two countries and one big table. A demo family to explore, edit, export — or delete once you start your own.';

/** A rich, editable 35-person, four-generation sample with remarriage, two root families and living/deceased branches. */
export function createDemoProject(name = DEMO_PROJECT_NAME): FamilyProject {
  const now = new Date().toISOString();
  const people: Person[] = [
    // ── Generation I: Florence ──────────────────────────────────────────────
    p('demo_giuseppe', 'Giuseppe', 'Marchetti', 'male', true, '1918-03-14', '1998-11-02', 'Firenze, Italy', 'Tailor', 'Opened a small tailoring workshop near Santa Croce in 1946. Kept every customer’s measurements in a leather ledger.', 'Firenze, Italy'),
    p('demo_rosa', 'Rosa', 'Bianchi', 'female', true, '1922-06-08', '2004-01-19', 'Firenze, Italy', 'Seamstress', 'Married Giuseppe in 1943, in the middle of the war. Her embroidery still decorates the family tablecloth.', 'Firenze, Italy'),
    // ── Generation I: Brno ──────────────────────────────────────────────────
    p('demo_jiri', 'Jiří', 'Novák', 'male', true, '1920-09-30', '1991-04-11', 'Brno, Czechoslovakia', 'Bookbinder', 'Bound books for the university library for forty years and taught his grandchildren to repair paper.', 'Brno, Czechoslovakia'),
    p('demo_marie', 'Marie', 'Svobodová', 'female', true, '1925-02-17', '2010-08-23', 'Brno, Czechoslovakia', 'Pianist', 'Accompanied silent films as a young woman and played piano every Sunday until she was 85.', 'Brno, Czechoslovakia'),
    // ── Generation II: their children ───────────────────────────────────────
    p('demo_elena', 'Elena', 'Marchetti', 'female', false, '1946-04-02', '', 'Firenze, Italy', 'Architect', 'Trained in Florence and still sketches every building she visits.'),
    p('demo_petr', 'Petr', 'Novák', 'male', false, '1948-07-21', '', 'Brno, Czechoslovakia', 'Professor of history', 'Met Elena on a study trip to Florence in 1970. They wrote letters for two years before marrying.'),
    p('demo_marco', 'Marco', 'Marchetti', 'male', false, '1949-10-05', '', 'Firenze, Italy', 'Chef', 'Runs a trattoria near the Arno. His ragù recipe is a closely guarded family secret.'),
    p('demo_sofia', 'Sofia', 'Marchetti', 'female', true, '1953-01-12', '2018-06-30', 'Firenze, Italy', 'Journalist', 'Reported from Rome for three decades and kept every front page she ever published.', 'Roma, Italy'),
    p('demo_hana', 'Hana', 'Nováková', 'female', false, '1951-05-19', '', 'Brno, Czechoslovakia', 'Violinist', 'Plays with a chamber ensemble in Brno and collects folk songs from Moravia.'),
    // ── Partners of generation II ───────────────────────────────────────────
    p('demo_chiara', 'Chiara', 'Romano', 'female', false, '1952-08-30', '', 'Napoli, Italy', 'Painter', 'Her landscapes of Tuscany hang in the family homes of all three children.'),
    p('demo_nadia', 'Nadia', 'Moretti', 'female', false, '1960-12-11', '', 'Bologna, Italy', 'Bookseller', 'Runs an independent bookshop; met Marco when he catered her opening night.'),
    p('demo_david', 'David', 'Weiss', 'male', false, '1949-03-27', '', 'Wien, Austria', 'Luthier', 'Repairs violins and cellos in a workshop filled with wood shavings and old recordings.'),
    p('demo_andreas', 'Andreas', 'Keller', 'male', false, '1950-11-08', '', 'Zürich, Switzerland', 'Photojournalist', 'Covered conflicts and elections across Europe; settled in Rome, where he met Sofia in a newsroom.'),
    // ── Generation III: cousins ─────────────────────────────────────────────
    p('demo_luca', 'Luca', 'Novák', 'male', false, '1975-02-14', '', 'Brno, Czechoslovakia', 'Product designer', 'Lives in Vienna, designs accessible furniture, and cycles everywhere.'),
    p('demo_anna', 'Anna', 'Novák', 'female', false, '1978-09-03', '', 'Brno, Czechoslovakia', 'Data scientist', 'Works on public-health models and bakes extraordinary bread on weekends.'),
    p('demo_tomas', 'Tomáš', 'Novák', 'male', false, '1981-06-25', '', 'Brno, Czechoslovakia', 'Photographer', 'Documents disappearing shopfronts across Central Europe and is godfather to six children.'),
    p('demo_matteo', 'Matteo', 'Marchetti', 'male', false, '1978-05-11', '', 'Firenze, Italy', 'Restaurateur', 'Took over the family trattoria from Marco and added a wood-fired oven.'),
    p('demo_isabella', 'Isabella', 'Marchetti', 'female', false, '1982-03-29', '', 'Firenze, Italy', 'Illustrator', 'Illustrates children’s books; her studio is the sunniest room in the house.'),
    p('demo_leo', 'Leo', 'Marchetti', 'male', false, '1995-08-17', '', 'Bologna, Italy', 'Sound designer', 'Marco and Nadia’s youngest, and the family’s unofficial photographer.'),
    p('demo_clara', 'Clara', 'Weiss', 'female', false, '1980-10-09', '', 'Wien, Austria', 'Cellist', 'Plays in an orchestra and teaches at the conservatory; married Mark in London in 2008.'),
    p('demo_jonas', 'Jonas', 'Weiss', 'male', false, '1984-04-22', '', 'Wien, Austria', 'Software engineer', 'Builds open-source tools for musicians and keeps the family photo archive in order.'),
    p('demo_felix', 'Felix', 'Keller', 'male', false, '1983-12-01', '', 'Zürich, Switzerland', 'Teacher', 'Teaches history and geography; inherited his father’s love of maps and cameras.'),
    // ── Partners of generation III ──────────────────────────────────────────
    p('demo_sophie', 'Sophie', 'Laurent', 'female', false, '1977-01-18', '', 'Lyon, France', 'Veterinarian', 'Met Luca at a design conference in Milan; they share a flat in Vienna.'),
    p('demo_daniel', 'Daniel', 'Kim', 'male', false, '1976-10-30', '', 'Seoul, South Korea', 'Physician', 'Born in Seoul, trained in Vienna, and works in emergency medicine.'),
    p('demo_lucia', 'Lucia', 'Ferrari', 'female', false, '1980-06-06', '', 'Modena, Italy', 'Teacher', 'Teaches primary school and grows tomatoes on every available balcony.'),
    p('demo_elisa', 'Elisa', 'Conti', 'female', false, '1984-02-20', '', 'Bologna, Italy', 'Museum curator', 'Curates modern art at a Bologna museum; married Isabella in 2018.'),
    p('demo_mark', 'Mark', 'Bennett', 'male', false, '1979-07-15', '', 'London, United Kingdom', 'Sound engineer', 'Records classical albums and collects vintage microphones.'),
    // ── Generation IV: the newest branches ──────────────────────────────────
    p('demo_emma', 'Emma', 'Novák', 'female', false, '2008-05-24', '', 'Wien, Austria', 'Student', 'Loves astronomy and plays the viola in her school orchestra.'),
    p('demo_noah', 'Noah', 'Novák', 'male', false, '2011-11-06', '', 'Wien, Austria', 'Student', 'Football, dinosaurs, and building very tall towers from books.'),
    p('demo_mina', 'Mina', 'Kim', 'female', false, '2012-07-19', '', 'Wien, Austria', 'Student', 'Draws comics about a cat detective.'),
    p('demo_theo', 'Theo', 'Kim', 'male', false, '2016-02-02', '', 'Wien, Austria', 'Student', 'The youngest of the Vienna cousins; never without a sketchbook.'),
    p('demo_giulia', 'Giulia', 'Marchetti', 'female', false, '2010-09-12', '', 'Firenze, Italy', 'Student', 'Helps in the trattoria on weekends and wants to be a pastry chef.'),
    p('demo_lorenzo', 'Lorenzo', 'Marchetti', 'male', false, '2014-04-26', '', 'Firenze, Italy', 'Student', 'Named after his great-grandfather; already taller than his sister.'),
    p('demo_ada', 'Ada', 'Marchetti-Conti', 'female', false, '2020-01-30', '', 'Bologna, Italy', '', 'The newest branch of the family.'),
    p('demo_oliver', 'Oliver', 'Bennett', 'male', false, '2014-08-08', '', 'London, United Kingdom', 'Student', 'Speaks English and German and is learning Italian from his grandmother Hana.'),
  ];

  const unions: Union[] = [
    u('demo_u_marchetti', ['demo_giuseppe', 'demo_rosa'], ['demo_elena', 'demo_marco', 'demo_sofia']),
    u('demo_u_novak', ['demo_jiri', 'demo_marie'], ['demo_petr', 'demo_hana']),
    u('demo_u_elena_petr', ['demo_elena', 'demo_petr'], ['demo_luca', 'demo_anna', 'demo_tomas']),
    u('demo_u_marco_chiara', ['demo_marco', 'demo_chiara'], ['demo_matteo', 'demo_isabella']),
    u('demo_u_marco_nadia', ['demo_marco', 'demo_nadia'], ['demo_leo']),
    u('demo_u_hana_david', ['demo_hana', 'demo_david'], ['demo_clara', 'demo_jonas']),
    u('demo_u_sofia_andreas', ['demo_sofia', 'demo_andreas'], ['demo_felix']),
    u('demo_u_luca_sophie', ['demo_luca', 'demo_sophie'], ['demo_emma', 'demo_noah']),
    u('demo_u_anna_daniel', ['demo_anna', 'demo_daniel'], ['demo_mina', 'demo_theo']),
    u('demo_u_matteo_lucia', ['demo_matteo', 'demo_lucia'], ['demo_giulia', 'demo_lorenzo']),
    u('demo_u_isabella_elisa', ['demo_isabella', 'demo_elisa'], ['demo_ada']),
    u('demo_u_clara_mark', ['demo_clara', 'demo_mark'], ['demo_oliver']),
  ];

  return {
    schemaVersion: SCHEMA_VERSION,
    id: newId('fam'),
    name: name.slice(0, 100) || DEMO_PROJECT_NAME,
    description: DEMO_PROJECT_DESCRIPTION,
    people,
    unions,
    collapsedFamilies: [],
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };
}
