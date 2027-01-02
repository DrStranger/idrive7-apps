# Changes of Cat Link

Newest first. Dates are when the build was pushed.

## Not released yet

- **Cat Link 0.1.0: a second app that does the work, so that Cat Clusters only draws.** It needs Cat Clusters 0.46.0 or newer; beside an older one it records nothing and says why.
  - **It takes over by your two presses only**: "Hand over to Cat Link" in Cat Clusters, then "Take over" here within two minutes, parked. The server's address, whose car it is and the settings come over. A code for the phone follows: Cat Link has its own key, for the same car. Taken too late, hand over once more by the same button. Nothing ever goes over by a time-out, during a trip, a demo or a theme's trial.
  - **The trips** go over first. The one that is under way is finished by Cat Clusters. A trip leaves the car's memory only when the server has confirmed it, and while any wait the page says not to remove the app.
  - **The faults** follow with the code. Until then Cat Link says nothing to the app «Ошибки».
  - **The cameras** go over by themselves, parked, after 20 warnings in a row that were the same as Cat Clusters' and at most half a second late. Cat Clusters goes on drawing them. The list of cameras comes from your server, by the key; without one there are no cameras here. The page counts them, «сверяю, 7 из 20», and says when the count began anew. With less than 150 MB of free memory there is no comparison on the road, and they go over at the first stop. In a country whose law forbids the warnings the page says that.
  - **Everything comes back** by one press in Cat Clusters.
  - **Without Cat Clusters** it asks one question first and records nothing before the answer; the switch in «Настройки» changes it later.
  - **Nothing of yours goes in silence.** The page says when room for the waiting trips runs out (from four fifths of about 40 MB) and how much is left. What is lost after all, erased, not recorded or cut off, it counts, each reason for itself, and says so until you press "Got it", over restarts too. A trip that a restart cut off is saved up to its last seconds. Trips that the server did not accept stay in the car and are counted as well.
  - **The page**: three views, 12 settings, English and Russian. The first line says whether all is well and, if not, what to do. No address, no code and no question that needs a hand for longer while driving.
  - It may use 56 MB of the car's memory for what waits. It draws nothing on the instrument cluster or the HUD and asks no unit of the car; `tools/cat_link_names_check.js` refuses a build that could.
  - **No room, no taking**: Cat Link takes the recording only once that is written in the car's memory. With no room there Cat Clusters goes on recording, the page says what to do, and the recording moves by itself as soon as there is room.
  - **One press for one handover**: taken back before anything went over, or handed over anew, and it waits for a new "Take over". A Cat Link installed anew takes nothing that was given to the one before it.
  - **The page says who works**: when Cat Clusters is silent for a minute or was removed, when the recording is switched off there, when it was given to a Cat Link that is gone, when the two minutes ran out, or when iDrive's memory takes no data, it says so and what to do.
  - Trips recorded alone, under another car and without a server, get the server that is handed over and a code of their own; then comes the car handed over.
  - It sends Cat Clusters' log beside its own, for Cat Clusters sends one only after a trip that it recorded itself.
  - It says how many old trips Cat Clusters still has to send, why the recording has not moved yet, and why the button over there would be refused at the moment.
  - Not checked on a car yet: none of this has run on one. The two apps, a drive, the cameras and the server were played on a computer.
