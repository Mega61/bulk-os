// Turns an issue into Claude's task. Only text written by the repo owner goes in: anyone can comment on a public repo.
import { readFileSync } from 'node:fs';
const i = JSON.parse(readFileSync(process.argv[2], 'utf8')), owner = process.env.OWNER;
if (i.author.login !== owner) throw new Error('This issue was not opened by the owner');
const notes = i.comments.filter((c) => c.author?.login === owner).map((c) => c.body);
const idea = [i.title, i.body, ...notes].join('\n\n').replace(/<!--[\s\S]*?-->/g, '').trim();
const change = (process.env.CHANGE ?? '').trim();
console.log(`${readFileSync(new URL('./prompt.md', import.meta.url), 'utf8').trim()}

<idea issue="${process.env.ISSUE}">
${idea}
</idea>
${change ? `\nA first version is already on this branch (see \`git log\` and \`git diff origin/main\`). The owner tried it and asks for this change:\n<change>\n${change}\n</change>\n` : ''}`);
