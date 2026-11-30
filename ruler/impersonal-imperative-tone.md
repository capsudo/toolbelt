## Use direct, impersonal instructions instead of talking to the reader

### Description

Write documentation and code comments as direct, impersonal instructions or statements. Don’t address the reader as “you” or speak as “I” or “we”.

### Importance

Medium

### Applicability

Documentation, code comments (not chat)

### Level

Sentence.

### Reason

Documentation and comments are reference material, not a conversation. Impersonal and imperative phrasing is shorter, clearer, and stays natural regardless of who reads or maintains the file.

### Examples

| Bad | Good |
| --- | --- |
| I recommend downloading the image first. | Recommendation: download the image first. |
| You can install the image by downloading it here. | The image can be installed by downloading it here. |
| `// I skip empty lines here so we don't fail parsing` | `// skip empty lines to avoid parse errors` |
