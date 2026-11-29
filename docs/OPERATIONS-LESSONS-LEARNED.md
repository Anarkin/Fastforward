# OPERATIONS-LESSONS-LEARNED

- Those a test can check are the tests of `app/src/test/lessons.test.ts`: add a lesson there rather than here when a test can check it
- Write over a file the app watches with `writeOver` or `writeWhenFree`, never by emptying it first
- Press a key only once what handles it has the focus
- Take what a page shows for settled with `untilSettled`, never after a sleep or two reads alike
- Start no installed program a test doesn't need, as `gh`, whose first start took 9 seconds in CI
- Rely on no window width, frame rate or speed of the machine
- Compare positions and sizes within a fraction of a pixel, never exactly: CI runs Windows at 125% and the rest at 100%, nightly at 150% and 175%, while other screens scale by other fractions
- Run a test that measures the page under a condition CI lacks, as another screen scale, before trusting it
