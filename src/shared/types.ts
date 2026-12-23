/** Shared domain types for Rootline. Used by both the browser app and the server. */

export const SCHEMA_VERSION = 1 as const;

export type Gender = 'female' | 'male';

export interface Person {
  id: string;
  givenName: string;
  familyName: string;
  gender: Gender;
  deceased: boolean;
  /** Free-form but ISO-friendly: "1952-04-12", "1952-04", "1952" or notes like "abt. 1952". */
  birthDate: string;
  deathDate: string;
  birthPlace: string;
  deathPlace: string;
  occupation: string;
  notes: string;
  /** Small data URL (resized client-side) or empty string. */
  photo: string;
  createdAt: string;
}

export interface Union {
  id: string;
  /** One or two partner ids. A single partner represents a single-parent family. */
  partners: string[];
  /** Children in their chosen sibling order. */
  children: string[];
  createdAt: string;
}

export interface FamilyProject {
  schemaVersion: typeof SCHEMA_VERSION;
  id: string;
  name: string;
  description: string;
  people: Person[];
  unions: Union[];
  /**
   * Parent-family keys (`familyKey(partners)`: the sorted partner ids joined with "+") whose
   * children branches are folded away in the diagram. Purely view state, but stored with the
   * project so folded branches survive reloads and take part in undo/redo.
   */
  collapsedFamilies: string[];
  createdAt: string;
  updatedAt: string;
  /** Server-side optimistic-concurrency token. */
  revision: number;
}

export type PersonInput = Partial<
  Pick<
    Person,
    | 'givenName'
    | 'familyName'
    | 'gender'
    | 'deceased'
    | 'birthDate'
    | 'deathDate'
    | 'birthPlace'
    | 'deathPlace'
    | 'occupation'
    | 'notes'
    | 'photo'
  >
>;

export type PersonPatch = PersonInput;

export type RelationKind = 'partner' | 'child' | 'parent';

export interface PreviewPerson {
  id: string;
  givenName: string;
  familyName: string;
  gender: Gender;
  deceased: boolean;
}

export interface ProjectPreview {
  people: PreviewPerson[];
  unions: Union[];
}

export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
  peopleCount: number;
  unionCount: number;
  generations: number;
  livingCount: number;
  deceasedCount: number;
  preview: ProjectPreview;
}

export const GENDER_LABELS: Record<Gender, string> = {
  female: 'Female',
  male: 'Male',
};

export const GENDERS: Gender[] = ['female', 'male'];

export const MAX_PEOPLE = 3000;
export const MAX_UNIONS = 4000;
export const MAX_PHOTO_CHARS = 1_500_000;