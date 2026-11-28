[`profile/syntax/writing.md`](<ai-memory-server-url>/web/w/default/_profile.<ai-memory-profile-id>/p/profile/syntax/writing.md)

# Writing checklist

The linked rule files contain the full rules. Update this checklist when a rule or its scope changes.

| Rule | Summary | Applicability | Level |
| --- | --- | --- | --- |
| [Keep only essential/relevant information, strip unnecessary details.](./writing/keep-essential-information-only.md) | Keep only essential/relevant information, strip unnecessary details. | Comments, documentation, chat | Sentence, paragraph, document |
| [Start a README with what the project does](./writing/readme-intro.md) | Start a README with what the project does: name the input and the result before describing the implementation. | README introductions | Section |
| [Keep each paragraph on one topic](./writing/one-topic.md) | Keep each paragraph on one topic. Move unrelated details where they belong or delete them. | Comments, documentation, chat | Paragraph |
| [Introduce things before referring to them](./writing/introduce-notion-before-using-it.md) | Introduce things before referring to them. Put sentences in the order needed to follow the explanation. | Comments, documentation, chat | Paragraph |
| [Use lists for steps or related items](./writing/use-lists-when-needed-only.md) | Use lists for steps or related items. If the point is how two facts are connected, explain that connection in a sentence. | Comments, documentation, chat | Paragraph |
| [Describe what the app does in everyday words](./writing/ordinary-language.md) | Describe the behavior the way you would explain it aloud. Keep technical names when they identify something important. | Comments, documentation, chat | Sentence |
| [Avoid something as the subject, performing an action. Use the passive voice instead.](./writing/avoid-something-as-performing-action.md) | Avoid *something* as the subject, performing an action. Use the passive voice instead. Common expressions such as “a process exits” and “a function returns” are fine. | Comments, documentation, chat | Sentence |
| [Describe the behavior instead of saying something “wins” over another](./writing/no-game-metaphors.md) | Say which handler runs and what happens to the event, not which handler “wins”. | Comments and docs about event handling | Sentence |
| [Explain why the code does this](./writing/comment-purpose.md) | Explain the purpose beside the operation. Don’t just translate the code into English. | Code comments | Comment |
| [Explain underlying cause, not only the consequence.](./writing/cause-and-effect.md) | Explain underlying cause, not only the consequence. | Comments, documentation, chat | Sentence |
| [Keep the same name for the same thing](./writing/reuse-same-term.md) | Keep an agreed name unless it would be misleading. Don’t introduce a synonym just to avoid repeating it. | Comments, documentation, chat | Word |
| [Choose the documentation type that corresponds to the question it should answer.](./writing/documentation-type.md) | Use tutorials for guided practice, how-tos for steps, reference for exact options, and explanations for why something works. | Documentation | Document |
| [Make it clear whether a word is a noun or a verb](./writing/noun-or-verb.md) | If a word such as “record” could be a noun or a verb, rewrite the sentence so only the intended reading makes sense. | Comments, documentation, chat | Sentence |
| [Describe what the code actually checks, without assumptions.](./writing/describe-code-without-assumptions.md) | Don’t describe an operation implying it works as expected, describe the actual code. | Comments and docs about conditions | Sentence |
| [Use lowercase; keep identifiers as written](./writing/use-lowercase.md) | Use uppercase when absolutely required like for acronyms or to preserve identifier spelling. | Code comments, git commit messages | Sentence |
| [Explain unusual arguments beside their values](./writing/positional-arguments.md) | Explain an unusual positional argument beside its value. Leave obvious arguments alone. | Code comments on positional arguments | Comment |
| [Don't rewrite user comments when editing code](./writing/preserve-user-comments.md) | When moving or rewriting code, keep user comments, usage examples and argument notes as written unless asked to change them. | Refactors and file or language migrations | Document |
| [Describe a fix by saying what failed and when](./writing/explain-fixes.md) | Name the action that failed, the condition that caused it and what now happens instead. | Fix descriptions and troubleshooting docs | Paragraph |
| [Keep maintainer notes out of setup instructions](./writing/development-notes.md) | Keep contributor checks in a Development section, separate from installation and setup. | README setup and development sections | Section |
| [One line table rows](./writing/one-line-table-rows.md) | Keep short labels together with `&nbsp;`, especially in the first column. | Documentation, chat | Table |
