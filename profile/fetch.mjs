// Reads public GitHub data for the configured user through the GraphQL API
// and saves it to profile/data/github.json. Needs GITHUB_TOKEN.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log('GITHUB_TOKEN is not set: nothing fetched. render.mjs will use labelled sample data.');
  process.exit(0);
}

const cfg = JSON.parse(await readFile(join(root, 'profile', 'config.json'), 'utf8'));
const login = cfg.username;

async function gql(query, variables = {}) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'profile-cards',
    },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.errors) {
    throw new Error(`GitHub GraphQL request failed (${res.status}): ${JSON.stringify(body.errors || body.message || body)}`);
  }
  return body.data;
}

const USER = `
query($login: String!, $after: String) {
  user(login: $login) {
    login
    createdAt
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    repositories(first: 100, after: $after, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        name
        stargazerCount
        languages(first: 20, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name color } }
        }
      }
    }
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount contributionLevel } }
      }
    }
  }
}`;

// first page + calendar
let page = await gql(USER, { login });
const user = page.user;
if (!user) throw new Error(`User ${login} not found`);
const repos = [...user.repositories.nodes];
while (page.user.repositories.pageInfo.hasNextPage) {
  page = await gql(USER, { login, after: page.user.repositories.pageInfo.endCursor });
  repos.push(...page.user.repositories.nodes);
}

// contributions per calendar year since the account was created (the API allows one year per range)
const firstYear = new Date(user.createdAt).getUTCFullYear();
const now = new Date();
const years = [];
for (let y = firstYear; y <= now.getUTCFullYear(); y++) years.push(y);
const yearFields = years
  .map((y) => {
    const to = y === now.getUTCFullYear() ? now.toISOString() : `${y}-12-31T23:59:59Z`;
    return `y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${to}") {
      totalCommitContributions
      contributionCalendar { weeks { contributionDays { date contributionCount } } }
    }`;
  })
  .join('\n');
const history = (await gql(`query($login: String!) { user(login: $login) { ${yearFields} } }`, { login })).user;

let commits = 0;
const days = new Map();
for (const y of years) {
  const c = history[`y${y}`];
  commits += c.totalCommitContributions;
  for (const w of c.contributionCalendar.weeks)
    for (const d of w.contributionDays) if (d.date.startsWith(String(y))) days.set(d.date, d.contributionCount);
}

const languages = new Map();
for (const r of repos)
  for (const e of r.languages.edges) {
    const l = languages.get(e.node.name) || { name: e.node.name, color: e.node.color, size: 0 };
    l.size += e.size;
    languages.set(e.node.name, l);
  }

const cal = user.contributionsCollection.contributionCalendar;
const out = {
  fetchedAt: new Date().toISOString(),
  login: user.login,
  createdAt: user.createdAt,
  followers: user.followers.totalCount,
  totals: {
    commits,
    pullRequests: user.pullRequests.totalCount,
    issues: user.issues.totalCount,
    stars: repos.reduce((s, r) => s + r.stargazerCount, 0),
    repos: user.repositories.totalCount,
  },
  languages: [...languages.values()].sort((a, b) => b.size - a.size),
  // per repository, so the card can weigh every repo the same (a committed venv or vendored
  // library in one repo would otherwise drown out everything else)
  repoLanguages: repos.map((r) => ({ repo: r.name, languages: r.languages.edges.map((e) => ({ name: e.node.name, color: e.node.color, size: e.size })) })),
  calendar: {
    total: cal.totalContributions,
    days: cal.weeks.flatMap((w) => w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount, level: d.contributionLevel }))),
  },
  history: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({ date, count })),
};

await mkdir(join(root, 'profile', 'data'), { recursive: true });
await writeFile(join(root, 'profile', 'data', 'github.json'), JSON.stringify(out, null, 2) + '\n');
console.log(
  `Saved profile/data/github.json: ${out.totals.commits} commits, ${out.totals.pullRequests} PRs, ${out.totals.issues} issues, ` +
    `${out.totals.stars} stars, ${out.totals.repos} repos, ${out.followers} followers, ${out.languages.length} languages.`,
);
