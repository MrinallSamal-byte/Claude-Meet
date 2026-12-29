# What it relies on in the Meet page

Meet has no official way to read captions without a review by Google, so the extension reads the page. Everything about the page is in `extension/lib/meet-page.js` and `extension/seat/`, and nowhere else.

| Part | How it's found | If it's gone |
| --- | --- | --- |
| Captions | A named region with pictures and names, then its shape | The panel says so, and you can point at them |
| Chat | Message ids on each message | The panel asks you to open the chat |
| Shared screen | The biggest video that isn't a person's tile | You can point at it |
| How many are here | The number on Meet's people button | Any new name counts as somebody who just came |
| Microphone, camera, hand, leave | Meet's own icon names, not their language | The seat writes in the chat instead of speaking, or tells you |
| Waiting room | The join button and Meet's own messages | It stops and tells you |

When Meet changes, these are the places to look at first. `test/fake-meet.html` copies the structure and is what the tests use.
