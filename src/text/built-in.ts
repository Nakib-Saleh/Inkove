// The templates that come with the app, as Markdown. Loaded when the templates are first opened.
const day = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
/** The first day of the week where the reader lives, with Sunday as 0. */
function firstDay() {
  try {
    const l = new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    return (l.getWeekInfo?.() ?? l.weekInfo ?? { firstDay: 1 }).firstDay % 7;
  } catch { return 1; }
}
function week(now: Date) {
  const first = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() - firstDay() + 7) % 7);
  return Array.from({ length: 7 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i));
}

/** `about` is what the page starts with, for its small picture. */
export interface BuiltIn { id: string; name: string; about: string; title: (now: Date) => string; text: (now: Date) => string }
export const BUILT_IN: BuiltIn[] = [
  {
    id: 'lecture', name: 'Lecture notes', about: 'Course, lecturer\nMain ideas\nDefinitions and theorems\nWorked example\nQuestions\nSummary', title: now => `Lecture, ${day(now)}`,
    text: () => `| Course | Lecturer | Reading |
| --- | --- | --- |
| | | |

## Main ideas

- 

## Definitions and theorems

**Definition.** 

**Theorem.** 

<details>
<summary>Proof</summary>

</details>

## Worked example

<br>

## Questions

- [ ] 

## Summary

*In three sentences, on the same day:*

<br>
`,
  },
  {
    id: 'week', name: 'Weekly plan', about: 'Must be done\nDay by day\nDue soon\nLook back', title: now => `Week of ${day(week(now)[0])}`,
    text: now => `## Must be done

- [ ] 
- [ ] 
- [ ] 

## Day by day

| Day | Classes | Study | Done |
| --- | --- | --- | --- |
${week(now).map(d => `| ${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })} | | | |`).join('\n')}

## Due soon

| What | Course | Due |
| --- | --- | --- |
| | | |
| | | |

## Look back

- What went well: 
- What to do differently: 
`,
  },
  {
    id: 'assignment', name: 'Assignment', about: 'Course, due date, marks\nWhat is asked\nSteps\nWorking\nBefore handing in', title: () => 'Assignment',
    text: () => `| Course | Due | Marks | Hand in |
| --- | --- | --- | --- |
| | | | |

## What is asked

<br>

## Steps

- [ ] Say the question in my own words
- [ ] List what is given and what is wanted
- [ ] First full attempt
- [ ] 

## Working

### Question 1

**Given:** 

**To find:** 

<br>

### Question 2

<br>

## Before handing in

- [ ] Every part is answered
- [ ] Units, signs and edge cases are checked
- [ ] The code runs from a clean copy
- [ ] Sources are named
`,
  },
  {
    id: 'lab', name: 'Lab report', about: 'Aim\nBackground\nMethod\nResults\nDiscussion\nConclusion', title: () => 'Lab report',
    text: now => `| Course | Date | Partners |
| --- | --- | --- |
| | ${day(now)} | |

## Aim

<br>

## Background

<br>

## Method

1. 

## Results

| Run | Input | Measured | Expected | Error (%) |
| --: | --- | --- | --- | --- |
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |

$$\\text{error} = \\frac{|\\text{measured} - \\text{expected}|}{|\\text{expected}|} \\times 100\\%$$

## Discussion

- What the results show: 
- Where the error comes from: 
- What I would change: 

## Conclusion

<br>
`,
  },
  {
    id: 'reading', name: 'Reading notes', about: 'Author, year, link\nIn two sentences\nMain points\nQuotes\nNot clear yet', title: () => 'Reading notes',
    text: () => `| Author | Year | Pages | Link |
| --- | --- | --- | --- |
| | | | |

## In two sentences

<br>

## Main points

- 

## How it is shown

<br>

## Quotes

> 

## Not clear yet

- [ ] 

## Use it for

- 
`,
  },
];
