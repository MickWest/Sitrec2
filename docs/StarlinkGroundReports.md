# Checking for Starlink flares in ground reports

For observers, dispatchers and investigating officers. If the observer was flying, use the [flight crew guide](StarlinkFlightReports.md).

## Record the account first

Start with “What did you see?” Keep each witness’s account separate.

| Ask | Record |
| --- | --- |
| Where were you? | Address, intersection or coordinates and any obstructions |
| When did this happen? | Date, time, zone, clock source, uncertainty and duration. Keep call time separate. |
| Which way were you looking? | Landmark or compass direction, true or magnetic north, height above the horizon |
| How did the lights change? | Number visible at once, motion, brightening, fading and any original photos or video |

## Check the sighting

1. Open [Starlink Horizon Flares (SHF)](../tools/shf/index.html) and select **On ground**. Enter the witness’s location, including the region for a town with a common name. Verify the resolved place below the field. A blank location uses your device’s position. Enter decimal coordinates to avoid sending an address to the place search service.
2. Choose **Local at location** or **UTC+0 (Zulu)** to match the witness’s clock. Enter the sighting date and time. Verify the place, zone and UTC date. If the hour repeated and you’re unsure which one, check both.
3. In **Direction**, enter a compass point or degrees clockwise from true north. For example, NW, northwest and 315° give the same bearing. Leave it blank for an unknown or magnetic bearing.
4. Optionally record the witness’s own words under **Witness statement**. Omit personal details. Select **Check sighting**. **Find next flares** looks ahead.

## Explain the result

Several satellites can briefly reflect sunlight in the same patch of sky. Look for lights moving and fading low over the horizon. The solid cyan line shows the Sun’s compass direction at the entered time. The dashed pink line shows the reported bearing.

The headline gives the **average number of bright flares predicted per minute in all directions**. For a ground report, SHF uses the full hour from 30 minutes before the sighting to 30 minutes after it. For example, 30 flares in that hour give an average of 0.5 per minute, or **light** activity. Several can occur together with a long gap afterward.

Check two details before drawing a conclusion.

- Check the separate count for **five minutes before and after** the report. The hour can be busy even when those ten minutes are quiet.
- If you entered a bearing, check how many flares fell **within 10° of that bearing** over the full hour. For a northwest bearing of 315° true, that means 305° through 325°. A flare in that direction may have occurred well before or after the sighting.

The chart spans one hour on either side of the sighting. SHF counts each flare once at its peak if the model predicts it will be bright enough. Clouds, haze or obstructions can hide it. The activity label describes frequency. Simulated orbits cannot identify individual satellites.

**Copy summary** includes the witness statement separately from the model results. Review the statement and precise coordinates before sharing. **New report** clears the form and any uploaded orbits. **Open in Sitrec** leaves the statement behind, pauses at the sighting time and uses your bearing if supplied. Sitrec loads its own orbit data. [Compare the original video](Starlink.md#step-5---add-video), including when each light appears and fades.

> Example case note — The witness saw three lights low in the northwest at 22:30 local time. SHF predicted light activity from 22:00 to 23:00, including three flares toward the northwest. It predicted none in any direction from 22:25 to 22:35. Check the witness’s time estimate. The lights remain unidentified.
