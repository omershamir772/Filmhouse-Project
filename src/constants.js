// Shared vocabulary for the platform.

// Where someone is in their career. Shown as a badge on every profile.
const MEMBER_STATUSES = ['Student', 'Freelancer', 'Alumni', 'Institution'];

// Credits every film must carry before it can be published.
const REQUIRED_ROLES = ['Director', 'Cinematographer', 'Editor'];

// Optional credits a filmmaker can add on top of the required ones.
const OPTIONAL_ROLES = [
  'Producer',
  'Writer',
  'Gaffer / Lighting',
  'Production Design / Art',
  'Sound',
  'Composer',
  'Colorist',
  'Costume',
  'Makeup',
  'Assistant Director',
  'Actor',
  'Other', // with a free-text label (credits.custom_role / users.craft_other)
];

const ALL_ROLES = [...REQUIRED_ROLES, ...OPTIONAL_ROLES];

// How a member is connected to their school or institution. Optional: a profile can have none.
const AFFILIATIONS = {
  student: 'Current Student',
  alumni: 'Graduated / Alumni',
  faculty: 'Teaching / Faculty',
};

// Lifecycle of a film credit. Kept as plain strings so new states (e.g. 'invited', 'claimed') can be
// added later without a schema change — see docs/PRODUCT_DECISIONS.md.
const CREDIT_STATUS = {
  unregistered: 'unregistered', // plain-text name, person not on FilmHouse (yet)
  pending: 'pending', // tagged member hasn't confirmed yet
  confirmed: 'confirmed', // tagged member confirmed (or tagged themselves)
  declined: 'declined', // tagged member said it isn't them; shown as plain text
};

// Remote / from-home bulletins use this instead of a country.
const REMOTE = 'remote';

// Bulletin board post types.
const POST_TYPES = {
  crew_call: 'Crew call',
  available: 'Available for work',
};

// Recommendations must be long enough to be a real critique.
const MIN_RECOMMENDATION_WORDS = 200;

module.exports = {
  MEMBER_STATUSES,
  REQUIRED_ROLES,
  OPTIONAL_ROLES,
  ALL_ROLES,
  POST_TYPES,
  MIN_RECOMMENDATION_WORDS,
  AFFILIATIONS,
  CREDIT_STATUS,
  REMOTE,
  COUNTRIES: require('./data/countries'),
};
