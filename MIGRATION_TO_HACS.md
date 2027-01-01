# Move Mediarr Card to HACS

1. Back up your current dashboard resources and card configuration.
2. Open **HACS → ⋮ → Custom repositories**. Add
   `https://github.com/BMWfan/homeassistant-mediarr-card` as **Dashboard**.
3. Download **Mediarr Card**.
4. Open **Settings → Dashboards → Resources**. Verify that exactly one JavaScript module points to
   `/hacsfiles/homeassistant-mediarr-card/mediarr-card.js`. Keep any cache query added by HACS.
5. Remove obsolete resources such as `/local/mediarr-card/mediarr-card.js`
   or `/hacsfiles/mediarr-card/mediarr-card.js` to avoid duplicate registrations.
6. Reload the browser and verify the card before deleting any old files.

Use HACS for future updates. If you need to revert, remove the new resource
and restore the previous module and configuration from your backup.
