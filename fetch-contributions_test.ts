import { assertEquals } from "@std/assert";
import { contributionTotals, type Repo, sumStars, topLanguages, type YearBlock } from "./fetch-contributions.ts";

const repo = (name: string, stars: number, langs: [string, number][], isFork = false): Repo => ({
    name,
    isFork,
    stargazerCount: stars,
    languages: { edges: langs.map(([lang, size]) => ({ size, node: { name: lang } })) },
});

const repos = [
    repo("a", 3, [["Rust", 600], ["Python", 200]]),
    repo("b", 2, [["Python", 400], ["HTML", 900]]),
    repo("fork", 5, [["Go", 5000]], true),
    repo("skipme", 1, [["C", 9000]]),
];

Deno.test("sumStars counts forks and drops excluded repos", () => {
    assertEquals(sumStars(repos, ["skipme"]), 10);
});

Deno.test("topLanguages skips forks, excluded repos and hidden languages; shares sum over shown", () => {
    const langs = topLanguages(repos, ["skipme"], ["html"], 8);
    assertEquals(langs.map((l) => [l.name, l.size]), [["Rust", 600], ["Python", 600]]);
    assertEquals(langs.map((l) => l.share), [0.5, 0.5]);
    assertEquals(topLanguages(repos, ["skipme"], [], 1).map((l) => l.name), ["HTML"]);
});

const by = (...names: string[]) => names.map((nameWithOwner) => ({ repository: { nameWithOwner } }));
const year = (commits: number, c: string[], i: string[], p: string[]): YearBlock => ({
    totalCommitContributions: commits,
    commitContributionsByRepository: by(...c),
    issueContributionsByRepository: by(...i),
    pullRequestContributionsByRepository: by(...p),
});

Deno.test("contributionTotals sums commits and dedupes repos across years", () => {
    const years = [
        year(10, ["Me/own", "x/one"], ["y/two"], ["x/one"]),
        year(5, ["x/one"], [], ["z/three", "me/own2"]),
    ];
    assertEquals(contributionTotals(years, "me", false), { commits: 15, contributedTo: 3, saturated: false });
    assertEquals(contributionTotals(years, "me", true).contributedTo, 5);
});
