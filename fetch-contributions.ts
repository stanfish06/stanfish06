import { Schema } from "effect";
import { buildPreview, type Language, type Stats } from "./preview-svg.ts";

const tokenFile = ".env";
const tokenEnv = ["CONTRIB_TOKEN", "GITHUB_TOKEN"];
const outFile = "contributions.json";
const previewFile = "grid.svg";
const apiUrl = "https://api.github.com/graphql";
const maxAttempts = 3; // retries for GitHub 5xx responses
const retryDelayMs = 2000;

// Stats options
const pageSize = 100; // GitHub max for `first` and `maxRepositories`
const starExcludeRepos: string[] = []; // repo names left out of the star count
const contribIncludeOwnRepos = false; // count your own repos in "contributed to"

// Language options
const langExcludeRepos = [
    "dot-agents",
    "skillquarium",
    "Chikungunya-Zika",
    "meme",
    "clawd",
    "phage",
    "bacteria-phage-simulation",
    "google-colab",
]; // repo names left out of language sizes
const langHide = ["HTML", "Jupyter Notebook", "MATLAB", "Mathematica"]; // dropped before taking the top langCount
const langCount = 8;
const langsPerRepo = 10; // languages read per repo, largest first

const levels = {
    NONE: 0,
    FIRST_QUARTILE: 1,
    SECOND_QUARTILE: 2,
    THIRD_QUARTILE: 3,
    FOURTH_QUARTILE: 4,
} as const;

const Repo = Schema.Struct({
    name: Schema.String,
    isFork: Schema.Boolean,
    stargazerCount: Schema.Number,
    languages: Schema.Struct({
        edges: Schema.Array(Schema.Struct({ size: Schema.Number, node: Schema.Struct({ name: Schema.String }) })),
    }),
});
export type Repo = typeof Repo.Type;

const RepoPage = Schema.Struct({
    pageInfo: Schema.Struct({ hasNextPage: Schema.Boolean, endCursor: Schema.NullOr(Schema.String) }),
    nodes: Schema.Array(Repo),
});

const User = Schema.Struct({
    login: Schema.String,
    pullRequests: Schema.Struct({ totalCount: Schema.Number }),
    repositories: RepoPage,
    contributionsCollection: Schema.Struct({
        contributionYears: Schema.Array(Schema.Number),
        contributionCalendar: Schema.Struct({
            totalContributions: Schema.Number,
            weeks: Schema.Array(
                Schema.Struct({
                    contributionDays: Schema.Array(
                        Schema.Struct({
                            date: Schema.String,
                            weekday: Schema.Number,
                            contributionCount: Schema.Number,
                            contributionLevel: Schema.Literals(Object.keys(levels) as (keyof typeof levels)[]),
                        }),
                    ),
                }),
            ),
        }),
    }),
});

const ByRepo = Schema.Array(Schema.Struct({ repository: Schema.Struct({ nameWithOwner: Schema.String }) }));
const YearBlock = Schema.Struct({
    totalCommitContributions: Schema.Number,
    commitContributionsByRepository: ByRepo,
    issueContributionsByRepository: ByRepo,
    pullRequestContributionsByRepository: ByRepo,
    repositoryContributions: Schema.optional(Schema.Struct({ nodes: ByRepo })),
});
export type YearBlock = typeof YearBlock.Type;

// only the queried root (user or viewer) is present
const MainData = Schema.Struct({
    user: Schema.optional(Schema.NullOr(User)),
    viewer: Schema.optional(Schema.NullOr(User)),
});
const PageData = Schema.Struct({ user: Schema.Struct({ repositories: RepoPage }) });
const YearsData = Schema.Struct({ user: Schema.Record(Schema.String, YearBlock) });
const Envelope = Schema.Struct({
    data: Schema.optional(Schema.Unknown),
    errors: Schema.optional(Schema.Array(Schema.Struct({ message: Schema.String }))),
});

const repoFields =
    `pageInfo { hasNextPage endCursor } nodes { name isFork stargazerCount languages(first: ${langsPerRepo}, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name } } } }`;
const userFields =
    `login pullRequests { totalCount } repositories(ownerAffiliations: OWNER, first: ${pageSize}) { ${repoFields} } contributionsCollection { contributionYears contributionCalendar { totalContributions weeks { contributionDays { date weekday contributionCount contributionLevel } } } }`;
const pageQuery =
    `query($login: String!, $after: String!) { user(login: $login) { repositories(ownerAffiliations: OWNER, first: ${pageSize}, after: $after) { ${repoFields} } } }`;

// contributionsCollection spans at most one year, so all-time totals take one aliased field per year
function yearsQuery(years: readonly number[]): string {
    const byRepo = (field: string) => `${field}(maxRepositories: ${pageSize}) { repository { nameWithOwner } }`;
    const ownRepos = contribIncludeOwnRepos
        ? `repositoryContributions(first: ${pageSize}) { nodes { repository { nameWithOwner } } }`
        : "";
    const fields = years.map((y) =>
        `y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${y}-12-31T23:59:59Z") { totalCommitContributions ${
            byRepo("commitContributionsByRepository")
        } ${byRepo("issueContributionsByRepository")} ${byRepo("pullRequestContributionsByRepository")} ${ownRepos} }`
    );
    return `query($login: String!) { user(login: $login) { ${fields.join(" ")} } }`;
}

/** Sum stars over owned repos, forks included (matches github-readme-stats). */
export function sumStars(repos: readonly Repo[], exclude: readonly string[]): number {
    const skip = new Set(exclude);
    return repos.filter((r) => !skip.has(r.name)).reduce((n, r) => n + r.stargazerCount, 0);
}

/** Byte size per language over non-fork repos; shares are relative to the languages shown. */
export function topLanguages(
    repos: readonly Repo[],
    exclude: readonly string[],
    hide: readonly string[],
    count: number,
): Language[] {
    const skip = new Set(exclude);
    const hidden = new Set(hide.map((h) => h.trim().toLowerCase()));
    const sizes = new Map<string, number>();
    for (const repo of repos) {
        if (repo.isFork || skip.has(repo.name)) continue;
        for (const edge of repo.languages.edges) {
            sizes.set(edge.node.name, (sizes.get(edge.node.name) ?? 0) + edge.size);
        }
    }
    const shown = [...sizes]
        .filter(([name]) => !hidden.has(name.toLowerCase()))
        .sort((a, b) => b[1] - a[1])
        .slice(0, count);
    const total = shown.reduce((n, [, size]) => n + size, 0);
    return shown.map(([name, size]) => ({ name, size, share: total ? size / total : 0 }));
}

/** All-time commits and distinct repos contributed to (commits, issues, PRs) across year blocks. */
export function contributionTotals(
    years: readonly YearBlock[],
    login: string,
    includeOwn: boolean,
): { commits: number; contributedTo: number; saturated: boolean } {
    const repos = new Set<string>();
    let saturated = false;
    for (const y of years) {
        const lists = [
            y.commitContributionsByRepository,
            y.issueContributionsByRepository,
            y.pullRequestContributionsByRepository,
            y.repositoryContributions?.nodes ?? [],
        ];
        // a full list may be cut off at pageSize
        if (lists.some((list) => list.length >= pageSize)) saturated = true;
        for (const { repository } of lists.flat()) {
            const name = repository.nameWithOwner;
            if (includeOwn || !name.toLowerCase().startsWith(`${login.toLowerCase()}/`)) repos.add(name);
        }
    }
    const commits = years.reduce((n, y) => n + y.totalCommitContributions, 0);
    return { commits, contributedTo: repos.size, saturated };
}

function fail(message: string): never {
    console.error(message);
    Deno.exit(1);
}

async function readToken(): Promise<string> {
    for (const name of tokenEnv) {
        const value = Deno.env.get(name);
        if (value) return value.trim();
    }
    try {
        const raw = (await Deno.readTextFile(tokenFile)).trim();
        return raw.match(/GITHUB_TOKEN\s*=\s*(\S+)/)?.[1] ?? raw;
    } catch (err) {
        if (err instanceof Deno.errors.NotFound) fail(`No token: set ${tokenEnv.join(" or ")} or create ${tokenFile}`);
        throw err;
    }
}

async function gql(token: string, query: string, variables: Record<string, unknown>): Promise<unknown> {
    for (let attempt = 1;; attempt++) {
        const res = await fetch(apiUrl, {
            method: "POST",
            headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ query, variables }),
        });
        // GitHub returns 502 on slow queries; the contribution-per-year query can hit this
        if (res.status >= 500 && attempt < maxAttempts) {
            await res.body?.cancel();
            console.warn(`GitHub API ${res.status}, retry ${attempt}/${maxAttempts - 1}`);
            await new Promise((r) => setTimeout(r, retryDelayMs * attempt));
            continue;
        }
        if (!res.ok) fail(`GitHub API ${res.status}: ${await res.text()}`);
        const body = Schema.decodeUnknownSync(Envelope)(await res.json());
        if (body.errors?.length) fail(`GitHub API errors: ${body.errors.map((e) => e.message).join("; ")}`);
        return body.data;
    }
}

if (import.meta.main) {
    const login = Deno.env.get("CONTRIB_LOGIN") ?? "";
    const token = await readToken();

    const main = Schema.decodeUnknownSync(MainData)(
        await gql(
            token,
            login
                ? `query($login: String!) { user(login: $login) { ${userFields} } }`
                : `query { viewer { ${userFields} } }`,
            login ? { login } : {},
        ),
    );
    const user = main.user ?? main.viewer ?? fail(`No user found for ${login || "token owner"}`);

    // page through owned repos for stars and languages
    const repos = [...user.repositories.nodes];
    let page = user.repositories.pageInfo;
    while (page.hasNextPage && page.endCursor) {
        const next = Schema.decodeUnknownSync(PageData)(
            await gql(token, pageQuery, { login: user.login, after: page.endCursor }),
        );
        repos.push(...next.user.repositories.nodes);
        page = next.user.repositories.pageInfo;
    }

    const years = user.contributionsCollection.contributionYears;
    const yearData = years.length
        ? Schema.decodeUnknownSync(YearsData)(await gql(token, yearsQuery(years), { login: user.login }))
        : { user: {} };
    const totals = contributionTotals(Object.values(yearData.user), user.login, contribIncludeOwnRepos);
    if (totals.saturated) {
        console.warn(`A year hit the ${pageSize}-repo limit; "contributed to" may be undercounted`);
    }

    const calendar = user.contributionsCollection.contributionCalendar;
    const stats: Stats = {
        stars: sumStars(repos, starExcludeRepos),
        commits: totals.commits,
        prs: user.pullRequests.totalCount,
        contributedTo: totals.contributedTo,
    };
    const out = {
        login: user.login,
        generatedAt: new Date().toISOString(),
        total: calendar.totalContributions,
        weeks: calendar.weeks.map((week) =>
            week.contributionDays.map((day) => ({
                date: day.date,
                weekday: day.weekday,
                count: day.contributionCount,
                level: levels[day.contributionLevel],
            }))
        ),
        stats,
        languages: topLanguages(repos, langExcludeRepos, langHide, langCount),
    };

    await Deno.writeTextFile(outFile, JSON.stringify(out));
    await Deno.writeTextFile(previewFile, (await buildPreview(out)) + "\n");
    console.log(
        `Wrote ${outFile} and ${previewFile}: ${out.login}, ${out.weeks.length} weeks, ${out.total} contributions, ${repos.length} repos, ${years.length} years`,
    );
    console.log(JSON.stringify(stats), out.languages.map((l) => `${l.name} ${(l.share * 100).toFixed(1)}%`).join(", "));
}
