# Checking for Starlink flares in flight reports

Use the aircraft’s position at the sighting. For other reports see the [ground observer guide](StarlinkGroundReports.md).

## Record the crew’s account

| Item | Details to keep |
| --- | --- |
| Time | Date, start and end times, clock source, zone and uncertainty |
| Position | Latitude, longitude, altitude, units and source |
| Direction | Window, angle from the nose, heading, true or magnetic reference, height above the horizon |
| Appearance | Number visible at once, motion, brightening, fading and any aircraft turns |
| Records | Time-stamped aircraft track and original video or photos |

**Separate heading from bearing.** Heading tells you where the nose points. Ground track can differ. If the heading is 350° true and the light is about 30° right of the nose, the estimated bearing to the light is 020° true. Keep the original description.

## Check one sighting

1. Open [Starlink Horizon Flares (SHF)](../tools/shf/index.html). Select **In flight** and leave **Forecast a flight route** unchecked.
2. Enter the aircraft’s coordinates and altitude in feet above mean sea level. Use the location button only if the device is at the sighting position. A blank altitude assumes 37,000 ft. Record any estimates.
3. Select **UTC+0 (Zulu)** for a UTC record and enter the UTC date and time. Use local time only if the clock matched the observation location. Check for a date change at midnight.
4. In **Direction**, enter the bearing to the light as a compass point or degrees true, such as WNW or 292.5°. Leave it blank if you only know the heading. Optionally record the crew’s own words under **Witness statement** and select **Check sighting**.

## Compare and report

The solid cyan line marks the Sun’s direction at the entered time. Several satellites can flare low in that direction in succession. The dashed pink line marks the reported bearing.

The headline gives the **average number of bright flares predicted per minute in all directions**. SHF uses the ten minutes from five minutes before the sighting to five minutes after it. For example, 20 flares in ten minutes give an average of 2 per minute, or **heavy** activity. The flares can come in bursts.

If you entered a bearing, check the separate count **within 10° of that bearing** over the same ten minutes. For 020° true, that means 010° through 030°. Heavy activity elsewhere gives little support for lights in that direction.

SHF holds the aircraft at the **sighting position and altitude** for both the count and the chart. The chart spans one hour before and after the report. SHF counts each flare once at its peak if the model predicts it will be bright enough. Viewing conditions can hide a flare. The activity label describes frequency and cannot identify a light.

**Copy summary** includes the statement separately from the model results. Review the statement and precise coordinates before sharing. **New report** clears the form and any uploaded orbits. **Open in Sitrec** leaves the statement behind and pauses at the sighting time, facing the reported bearing if supplied. Sitrec loads its own orbit data. [Load the actual flight track and compare the video](Starlink.md#step-3---set-the-camera-location).

For a route forecast, select **Forecast a flight route** and enter the **departure** date and time. For each endpoint, select an airport suggestion, type its code or enter coordinates. Verify the resolved places. Local uses the departure zone throughout the flight. SHF assumes a great-circle path at cruise altitude. An actual track gives a better estimate of the aircraft’s position at the sighting.

> Example crew note — At 02:15 UTC the crew reported lights about 30° right of the nose. With a heading of 350° true, we estimated the bearing at 020° true. SHF predicted 20 bright flares from 02:10 to 02:20 UTC, none within 10° of that bearing. Check the aircraft track and heading before attributing the lights to satellites.
