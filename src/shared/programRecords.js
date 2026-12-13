// ─── PROGRAM RECORDS ────────────────────────────────────────────────────────
// All-time marks for the Record Book. Each one comes from the program's own
// published history and Hall of Fame pages or from newspaper game stories.
// The "On the scoreboard" group is worked out from the game results we have,
// which start in 1990-91 (the Philadelphia Inquirer archive fills 1990-91 to
// 2004-05), so it says so on the page.
//  · big → the number or name shown large   · label → what it is   · who → detail line
export const programRecords = [
  { group: "Team", items: [
    { big: "1,618", label: "All-time wins", who: "1,618-816 from 1921-22 through 2025-26, a .665 winning percentage" },
    { big: "31-3",  label: "Best season record", who: "1995-96, state champions" },
    { big: "30-3",  label: "Second best season", who: "2012-13, state champions" },
    { big: "27",    label: "Longest winning streak", who: "1995-96, from a 4-3 start to the state title" },
    { big: "42",    label: "Straight Central League wins", who: "Through the 2012-13 season" },
    { big: "22",    label: "Straight wins", who: "1975-76, District 1 champions" },
    { big: "69-3",  label: "Best three year run", who: "1941 to 1943, three straight state titles" },
    { big: "59",    label: "Wins in two seasons", who: "2011-12 and 2012-13, both unbeaten in the league" },
    { big: "16",    label: "Points allowed per game", who: "1932-33, the program's first state champions" },
  ] },
  { group: "Individual", items: [
    { big: "2,883", label: "Career points", who: "Kobe Bryant '96, the Southeastern Pennsylvania record" },
    { big: "1,047", label: "Points in a season", who: "Kobe Bryant, 1995-96" },
    { big: "50",    label: "Points in a game", who: "Kobe Bryant, twice in 1995-96: against Marple Newtown on January 25 and Academy Park in the district playoffs on February 21" },
    { big: "44",    label: "Points in a game before Kobe", who: "Mitch McDaniel '63, against Norristown" },
    { big: "38",    label: "Most in a game since 1996", who: "Greg Robbins '09, against Upper Darby, January 21, 2009" },
    { big: "30.8",  label: "Points per game", who: "Kobe Bryant, 1995-96, with 12 rebounds and 6.5 assists" },
    { big: "22.2",  label: "Points and 12.2 rebounds", who: "Demetrius Lilley, 2020-21, the first 20 and 10 season since Bryant" },
    { big: "100",   label: "Career wins", who: "Justin McFadden '14, the first Ace to reach 100" },
    { big: "32",    label: "Straight games with a three", who: "Steve Meehan '08" },
  ] },
  { group: "On the scoreboard, since 1990-91", items: [
    { big: "96",    label: "Most points in a game", who: "96-76 over Haverford, December 12, 1995. The Aces scored 95 three more times that season" },
    { big: "53",    label: "Biggest margin of victory", who: "76-23 over Garnet Valley, January 20, 2012" },
    { big: "16",    label: "Fewest points allowed", who: "67-16 over Marple Newtown in 2006 and 46-16 over Haverford in 2015" },
    { big: "4 OT",  label: "Longest game", who: "79-75 at Ridley, December 18, 2001" },
  ] },
  { group: "State championship games", items: [
    { big: "21-16", label: "1933", who: "Over Altoona at the Palestra" },
    { big: "32-24", label: "1941", who: "Over Duquesne" },
    { big: "29-28", label: "1943", who: "Over Sharon" },
    { big: "48-43", label: "1996", who: "Over Erie Cathedral Prep at HersheyPark Arena" },
    { big: "60-58", label: "2006", who: "Over Schenley at the Giant Center" },
    { big: "63-47", label: "2013", who: "Over Chester at the Giant Center" },
  ] },
];

// ─── BEST SCORING GAMES ─────────────────────────────────────────────────────
// Single games from 1990-91 on: newspaper box scores and game stories through
// 2017-18 (public/data/inquirer), the program's Hudl box scores from 2018-19.
// Kobe holds the 11 best, so he gets his own list. Ties share a spot, oldest
// first. Robbins is 38 to match the program record above (the paper's box
// printed 37). Dates for the Hudl games are the film dates, checked against
// the schedule (Lilley's 34 at Upper Darby was 12/13/19, not the 12/14 title).
//  · pts → points   · head → bold line   · sub → result and date
export const bestGames = {
  group: "Best scoring games, since 1990-91",
  lists: [
    { title: "Kobe Bryant '96", items: [
      { pts: 50, head: "vs Marple Newtown",  sub: "95-64 win, January 25, 1996" },
      { pts: 50, head: "vs Academy Park",    sub: "95-68 win in the district playoffs, February 21, 1996" },
      { pts: 44, head: "at Strath Haven",    sub: "83-70 win in overtime, January 20, 1996" },
      { pts: 43, head: "vs Central Catholic (Toledo, Ohio)", sub: "65-60 win at the Beach Ball Classic in Myrtle Beach, December 27, 1995" },
      { pts: 43, head: "vs Lexington (Ky.)", sub: "76-70 win at the Beach Ball Classic, December 30, 1995" },
    ] },
    { title: "Everyone else", items: [
      { pts: 38, head: "Greg Robbins '09",  sub: "vs Upper Darby, 71-65 win, January 21, 2009" },
      { pts: 36, head: "Garry Kelly '92",   sub: "vs Springfield, 75-57 win, January 7, 1992" },
      { pts: 36, head: "Jack Forrest '19",  sub: "vs Neshaminy, 88-87 loss in double overtime in the state playoffs, March 14, 2018" },
      { pts: 36, head: "Sam Brown '23",     sub: "vs Neshaminy, 71-42 win in the district playoffs, February 21, 2023" },
      { pts: 35, head: "Alex Goodman '91",  sub: "vs Bartram, 84-73 loss at the Ardmore Rotary Tournament, December 28, 1990" },
      { pts: 35, head: "Jared Lewis '03",   sub: "at Interboro, 52-45 win in the district playoffs, February 12, 2003" },
    ] },
  ],
};
