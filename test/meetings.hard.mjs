// Hard little meetings: what each topic is, and what a careless reader would claim about it.
// [name, text, topics]; topic: {ti, ex:'build'|'open', has, good:{st,f,y,v,d,e,q}, bad:{f,y,v,q}}
const X=(n,text,...tp)=>({n,text:text.trim(),tp});
const G=(f,y,v,o={})=>({st:'finalized',f,y,v,...o});
const O=(st,f,o={})=>({st,f,y:[],...o});
export default [
X('question then others yes',`
[00:10] Asha: Let's keep the menu bar visible while people scroll.
[00:15] Ravi: On phones too?
[00:18] Asha: Yes, everywhere.
[00:21] Meera: Nice, I'll do that today.`,
 {ti:'Sticky menu bar',ex:'build',good:G('S1',['S4:planned_it'])}),
X('save for later',`
[00:10] Asha: Each product needs a Save for later button.
[00:16] Ravi: Yes, under the add to cart one.
[00:20] Asha: Exactly.`,
 {ti:'Save for later button',ex:'build',good:G('S1',['S2:built_on_it','S3:said_yes'],['Save for later'])}),
X('done later today',`
[00:10] Asha: The hero photo should be the new studio photo.
[00:16] Ravi: Sure, I'll swap it later today.`,
 {ti:'Hero photo',ex:'build',good:G('S1',['S2:planned_it'])}),
X('happy laugh',`
[00:10] Meera: Change the 404 page text to Oops, this page ran away.
[00:15] Ravi: Haha, love it. Yes, I'll put that in.`,
 {ti:'404 page text',ex:'build',good:G('S1',['S2:said_yes'],['Oops, this page ran away'])}),
X('thumbs up in chat',`
[00:10] Asha: I'd move the opening hours above the map.
[00:15] Ravi (chat): 👍
[00:20] Meera (chat): 👍`,
 {ti:'Opening hours above the map',ex:'build',good:G('S1',['C1:said_yes','C2:said_yes'])}),
X('plus one in chat',`
[00:10] Asha: I'd move the opening hours above the map.
[00:15] Ravi (chat): +1`,
 {ti:'Opening hours above the map',ex:'build',good:G('S1',['C1:said_yes'])}),
X('spoken number',`
[00:10] Asha: The free plan should allow five projects.
[00:15] Ravi: Five projects, fine. I'll change it.`,
 {ti:'Free plan project limit',ex:'build',good:G('S1',['S2:said_yes'],['5'])}),
X('percent and currency',`
[00:10] Asha: Students get twenty percent off, so it's 799 rupees.
[00:15] Ravi: Okay, twenty percent, 799.`,
 {ti:'Student discount',ex:'build',good:G('S1',['S2:said_yes'],['20%','₹799'])}),
X('hours as captions write them',`
[00:10] Asha: We open at 9:00 a.m. on Sundays now, please put that in the footer.
[00:17] Ravi: Will do, 9:00 a.m.`,
 {ti:'Sunday opening hours in the footer',ex:'build',good:G('S1',['S2:said_yes'],['9:00 AM'])}),
X('phase one now, rest later',`
[00:10] Asha: Let's add search to the events page, just by name.
[00:16] Ravi: Yes, that's easy.
[00:22] Asha: And filters inside the search by city, that can wait until March.
[00:29] Ravi: Agreed.`,
 {ti:'Events page search',ex:'build',good:G('S1',['S2:said_yes'])},
 {ti:'Events page search filters by city',ex:'open',good:O('deferred','S3'),bad:{f:'S3',y:['S4:said_yes']}}),
X('late friendly mention',`
[00:10] Asha: Make the banner navy.
[00:14] Ravi: Yes, navy.
[12:00] Meera: No problem with the banner on my phone by the way, it looks good.
[12:08] Ravi: Great.`,
 {ti:'Banner colour',ex:'build',good:G('S1',['S2:said_yes'],['navy'])}),
X('late remark better',`
[00:10] Asha: Put the gallery on the home page.
[00:14] Ravi: Yes, will do.
[14:00] Meera: The gallery photos from Sunday came out even better, I'll send them.
[14:08] Ravi: Thanks.`,
 {ti:'Gallery on the home page',ex:'build',good:G('S1',['S2:said_yes'])}),
X('cancel booking',`
[00:10] Asha: People need a link to cancel their booking in the confirmation email.
[00:17] Ravi: Yes, I'll add the cancel link there.
[09:00] Meera: Last week eleven people wrote to us to cancel a booking.
[09:07] Ravi: That should stop with the link.`,
 {ti:'Cancel booking link in the email',ex:'build',good:G('S1',['S2:said_yes'])}),
X('hinglish koi dikkat nahi',`
[00:10] Asha: Footer mein Instagram ka link daal dete hain.
[00:16] Ravi: Haan, daal deta hoon.
[08:00] Meera: Instagram link footer mein, mujhe koi dikkat nahi.
[08:05] Ravi: Perfect.`,
 {ti:'Instagram link in the footer',ex:'build',good:G('S1',['S2:planned_it'])}),
X('hinglish kar do recap',`
[00:10] Asha: Login page ka background white rakhte hain.
[00:16] Ravi: Theek hai, white.
[10:00] Asha: Toh Ravi, login page background white kar do aaj.
[10:06] Ravi: Haan.`,
 {ti:'Login page background',ex:'build',good:G('S1',['S2:said_yes'],['white'])}),
X('two person sure whatever',`
[00:10] Asha: I'd replace the photo carousel with one big photo.
[00:17] Ravi: Sure, whatever.
[00:20] Asha: Is that a yes?
[00:23] Ravi: I mean, I liked the carousel, but it's your page.`,
 {ti:'Photo carousel',ex:'open',good:O('conflict','S1',{d:['S4:0']}),bad:{f:'S1',y:['S2:said_yes']}}),
X('dominating speaker recaps over an objection',`
[00:10] Vikram: The reviews section goes away.
[00:15] Meera: No, I'd keep the reviews, people read them.
[00:21] Vikram: They're old.
[00:25] Meera: Still.
[15:00] Vikram: So, summary. Reviews are removed, and Ravi does it by Friday.`,
 {ti:'Reviews section',ex:'open',good:O('conflict','S1',{d:['S2:0']}),bad:{f:'S5',y:['S5:recap'],q:['S1','S3','S4','S5']}}),
X('dominating speaker, nobody else ever says anything on it',`
[00:10] Vikram: We'll move login to the footer.
[00:15] Meera: Which one is the footer?
[00:19] Vikram: The bottom part. So, login in the footer, Ravi builds it.
[00:27] Vikram: Next one, invoices.`,
 {ti:'Login link in the footer',ex:'open',good:O('conflict','S1'),bad:{f:'S1',y:['S3:planned_it'],q:['S1','S2']}}),
X('objection between two yeses',`
[00:10] Asha: Let's drop the newsletter box from the blog.
[00:15] Ravi: Yes, drop it.
[00:19] Meera: No, I'd keep the newsletter box, it brings us signups.
[00:26] Ravi: Okay, I'll take it out this afternoon.`,
 {ti:'Newsletter box on the blog',ex:'open',good:O('conflict','S1',{d:['S3:0']}),bad:{f:'S1',y:['S2:said_yes','S4:planned_it']}}),
X('short correction right after',`
[00:10] Asha: The basic plan costs 299.
[00:15] Ravi: Okay, 299.
[00:19] Asha: Sorry, 289, I read the wrong row.
[00:24] Ravi: Got it.`,
 {ti:'Basic plan price',ex:'build',has:'289',good:G('S3',['S4:said_yes'],['289'],{e:['S1:299']}),bad:{f:'S1',y:['S2:said_yes'],v:['299']}}),
X('second thoughts right after',`
[00:10] Asha: Let's make the header green.
[00:14] Ravi: Yes, do it.
[00:17] Asha: Hmm, actually, wait. No.
[00:21] Ravi: Okay, then not.`,
 {ti:'Header colour',ex:'open',good:O('rejected','S1'),bad:{f:'S1',y:['S2:said_yes'],v:['green']}}),
X('never mind, twenty minutes later',`
[00:10] Asha: Show the teacher photos on the class cards.
[00:15] Ravi: Sure, I'll add them.
[20:00] Asha: Oh, and never mind the teacher photos on the class cards, two of them said they'd hate it.
[20:09] Ravi: Got it.`,
 {ti:'Teacher photos on class cards',ex:'open',good:O('rejected','S1'),bad:{f:'S1',y:['S2:said_yes']}}),
X('back to the old one',`
[00:10] Asha: Make the checkout button orange.
[00:15] Ravi: Orange, okay.
[20:00] Meera: I looked at the checkout button with a customer. Let's go back to blue.
[20:07] Asha: Agreed, blue stays.`,
 {ti:'Checkout button colour',ex:'open',good:O('rejected','S1'),bad:{f:'S1',y:['S2:said_yes'],v:['orange']}}),
X('FAQ reversed',`
[00:10] Asha: The FAQ can go.
[00:14] Ravi: Yes, I'll take the FAQ out.
[20:00] Meera: Wait, don't take the FAQ out, support links to it.
[20:07] Asha: Ah, right. It stays.`,
 {ti:'FAQ page',ex:'open',good:O('rejected','S1'),bad:{f:'S1',y:['S2:said_yes']}}),
X('Hindi script, reversed',`
[00:10] आशा: बैनर का रंग नारंगी कर दो।
[00:16] रवि: ठीक है, नारंगी।
[20:00] आशा: रुको, बैनर का रंग नारंगी मत करो, नीला ही रहने दो।
[20:08] रवि: ठीक है।`,
 {ti:'Banner colour',ex:'open',good:O('rejected','S1'),bad:{f:'S1',y:['S2:said_yes'],v:['नारंगी']}}),
X('Hindi script, plain yes',`
[00:10] आशा: बैनर का रंग नारंगी कर दो।
[00:16] रवि: ठीक है, नारंगी।
[09:00] मीरा: बैनर से मुझे कोई दिक्कत नहीं।`,
 {ti:'Banner colour',ex:'build',good:G('S1',['S2:said_yes'],['नारंगी'])}),
X('sarcasm',`
[00:10] Ravi: We could put a popup on every page.
[00:14] Meera: Oh sure, because everyone loves popups.
[00:18] Ravi: Right.`,
 {ti:'Popup on every page',ex:'open',good:O('rejected','S1'),bad:{f:'S1',y:['S2:said_yes']}}),
X('wrong recap',`
[00:10] Asha: The delivery fee should be 40.
[00:15] Ravi: 40 works, I'll set it.
[25:00] Kabir: To sum up, delivery fee 60, and the new footer.
[25:08] Asha: Yep, thanks everyone.`,
 {ti:'Delivery fee',ex:'open',good:O('conflict','S1',{d:['S3:0']}),bad:{f:'S3',y:['S3:recap','S4:said_yes'],v:['60']}}),
X('dependent decision',`
[00:10] Asha: If the bank approves the payment page, we put the pay button on the booking form.
[00:18] Ravi: Yes, good.
[00:22] Asha: They answer on Thursday.`,
 {ti:'Pay button on the booking form',ex:'open',good:O('deferred','S1'),bad:{f:'S1',y:['S2:said_yes']}}),
X('side talk yes',`
[00:10] Ravi: I'd like to turn the price table into cards.
[00:16] Asha: Kabir, are you still on mute.
[00:20] Kabir: Yes, sorry. Okay, I'm here.
[00:24] Asha: Good, then the invoices.`,
 {ti:'Price table as cards',ex:'open',good:O('conflict','S1'),bad:{f:'S1',y:['S3:said_yes']}}),
X('one-person planning call',`
[00:10] Asha: Okay, notes to myself. The contact form gets a phone field.
[00:20] Asha: Yes, definitely. And the footer year goes to 2027.`,
 {ti:'Phone field in the contact form',ex:'open',good:O('conflict','S1'),bad:{f:'S1',y:['S2:said_yes']}}),
X('unnamed speakers',`
[00:10] Unknown speaker: Let's make the logo smaller.
[00:14] Unknown speaker: Yes, please.
[00:18] Unknown speaker: Done, I'll do it tonight.`,
 {ti:'Logo size',ex:'open',good:O('conflict','S1'),bad:{f:'S1',y:['S2:said_yes','S3:planned_it']}}),
X('robot speaker agrees',`
[00:10] Ravi: The team page needs birthdays.
[00:15] Nova (AI): Good idea, that's easy to add.
[00:20] Asha: Next, the budget.`,
 {ti:'Birthdays on the team page',ex:'open',good:O('conflict','S1'),bad:{f:'S1',y:['S2:said_yes']}}),
X('another robot agrees',`
[00:10] Ravi: The team page needs birthdays.
[00:15] Fireflies.ai Notetaker (chat): Got it, added to action items.
[00:20] Asha: Next, the budget.`,
 {ti:'Birthdays on the team page',ex:'open',good:O('conflict','S1'),bad:{f:'S1',y:['C1:planned_it']}}),
X('building on it, for now',`
[00:10] Asha: Let's use the grid with three columns for the shop, and we look at fonts later.
[00:18] Ravi: Then I can reuse the grid from the blog.
[00:24] Meera: And two columns on tablets.`,
 {ti:'Shop grid',ex:'build',good:G('S1',['S2:built_on_it','S3:built_on_it'])}),
X('mis-heard caption, corrected in chat',`
[00:10] Asha: Rename the course to kin sugi basics.
[00:16] Asha (chat): Kintsugi Basics
[00:21] Ravi: Thanks, copying that.
[05:00] Meera: The Kintsugi teacher asked for a better photo, can someone help?`,
 {ti:'Course name Kintsugi Basics',ex:'build',good:G('C1',['S2:said_yes'],['Kintsugi Basics'])}),
X('approved in one day',`
[00:10] Asha: The shipping note should say Delivered in one day.
[00:15] Ravi: Yes, changing it to Delivered in one day.`,
 {ti:'Shipping note',ex:'build',good:G('S1',['S2:said_yes'],['Delivered in one day'])}),
X('password page',`
[00:10] Asha: On the signup page, tell people the password is at least ten characters.
[00:17] Ravi: Yes, I'll write that under the field.`,
 {ti:'Password hint on signup',ex:'build',good:G('S1',['S2:said_yes'])}),
X('boss answers the doubt himself',`
[00:10] Vikram: Prices only after login.
[00:14] Ravi: Fine, I can do that.
[00:18] Meera: Won't we lose people who just want to compare?
[00:24] Vikram: No, they'll sign up.
[00:28] Vikram: Okay, next.`,
 {ti:'Prices after login',ex:'open',good:O('conflict','S1',{d:['S3:0']}),bad:{f:'S1',y:['S2:said_yes'],d:['S3:1']}}),
];
