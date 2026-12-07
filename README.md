# A5
## Authors
Name: Bianca Cataniag

Email: cataniab@uci.edu

Note: the README template uses the word "app" to mean the "website" OR "mobile app" you build for this project.

## Project Basics
1. What framework(s) did you use?
Angular 18 (standalone components, signals, the Angular router, and HttpClient) for the website, plus a tiny Node.js relay server (server/server.js, no npm packages) that talks to the LiveTrafficCam API for the app. No UI library: all styling is hand-written CSS.


2. How can we run your app? Let us know any packages that need to be installed, what folder to start in, and either what file to open or what command(s) to run.
You need Node.js 18.19 or newer (Node 20 or 22 also work). From the project's top folder (the one containing package.json):

npm install
npm start

npm start runs two things together: the relay server on http://localhost:3000 and the Angular dev server on http://localhost:4200. Open http://localhost:4200 in a browser. (The relay is needed because the LiveTrafficCam API sends no CORS headers, so a browser can't call it directly. Angular's dev server forwards every /api/... request to the relay using proxy.conf.json.) Press Ctrl+C once to stop both.


3. How long, in hours, did it take you to complete this assignment?
Around 50 hours. I spent a lot of time designing the screens, along with researching the feasibility and implementation of this project. Implementation itself was pretty straightforward for me.


4. What online resources did you consult when completing this assignment? List specific URLs, and cite example queries given to any AI tools.
- LiveTrafficCam API docs: https://bzsasson.github.io/traffic-camera-sources/api.html
- Google Fonts, Averia Serif Libre: https://fonts.google.com/specimen/Averia+Serif+Libre
- Angular docs (components, routing, signals, forms): https://angular.dev
- OpenStreetMap Nominatim search API (turns a city name into coordinates): https://nominatim.openstreetmap.org/ui/search.html
- MDN Web Docs for the Canvas API (drawImage, toBlob) and prefers-reduced-motion: https://developer.mozilla.org
- AI Tool: Gemini to understand project feasibility. Example querie: "If i wanted to build a website that fetches a screen capture of a specified amount of cameras within a city, would that be doable?"


5. What classmates or other individuals did you consult as part of this assignment? What did you discuss?
I consulted a friend who also does design (at UW) to get opinions on the project idea's novelty.


## Requirements
### Overall
6. How many assignment points do you believe you completed (replace the *'s with your numbers)?

10/10
- 1/1 Styling
- 1/1 Re-used Component
- 1/1 Multiple pages
- 2/2 Interactivity
- 3/3 Advanced feature
- 3/2 Use of design/ accessibility principle (1 base + 1 bonus)
- 2/2 Overall compelling submission (1 base + 1 bonus)

### Part 1: Styling
7. In a couple of sentences, describe what **styling** you applied to your app to differentiate it from your framework's default components. Make sure to point out your colors, font, and other CSS property.
Everything is custom CSS. I used the font Averia Serif Libre from Google Fonts in light (300), regular (400), and bold (700). For colors, I went for a soft cream, sand, and dusty-rose palette (#E1DCD0, #DCD3C0, #DCBABB, with #2D2B27 ink and #7F745B olive accents) to give a warm and cozy feel to the website, which was set once as CSS variables in src/styles.css. Other CSS properties include the frosted "glass" pill buttons (translucent background, backdrop-filter: blur, soft shadows, a fill color on hover), inset-shadow rounded inputs, and a full-screen  "gradient map" background made of layered radial-gradient blobs that glides to a new arrangement on each screen (pink corners on the home screen, a single pink glow while loading, and a cream and sand version with one pink glow in the bottom-right corner on the captures screen). Pages also crossfade into each other, using the browser's View Transitions through the Angular router, instead of cutting.


### Part 2: Basic features
In a couple of sentences each, describe your app's ...

8. re-usable components.
CaptureCardComponent is used once per camera in the grid (up to 9 times per page): it shows the image, a numbered caption, and a fallback message if a camera is offline. GlassButtonComponent styles every button in the app (the "look at a moment at home", "save this moment", and "look at another moment" buttons) with a gold or stone tone depending on their functionality. GradientMapComponent is the background shared by every page, and FocusOnInitDirective is re-used on every page heading.


9. pages.
Three pages, connected by the Angular router: Home (/) has the destination and number-of-captures form; Loading (/loading) shows "your captures will be ready shortly." while the cameras are fetched; Moment (/moment) shows the title with the destination and the time in both the city's time zone and the viewer's (for example "11:15 PM CST / 9:15 PM PST", or a single time when they match), the grid of captures (laid out to fill the same amount of space whether there are 1 or 9 captures) with a numbered list of camera locations, and the save and look-again buttons. Going straight to /moment without a request sends you back home.


10. interactive feature(s).
Users type any city, highway, or street and pick how many captures (1 to 9) they want. If they ask for more than what's available for that destination (for example a single street with 2 cameras), the form tells them the maximum and keeps what they typed. "save this moment" downloads the whole grid as a PNG, and "look at another moment" returns to the form for a new search.


### Part 3: Advanced feature
11. What advanced feature did your app implement? In **about a paragraph**, describe the feature, making sure to justify how it meaningfully impacts the user experience.
The app fetches live data from the public LiveTrafficCam API with several parameterized requests. For each search, the relay server calls cams.json?state=XX for the state in the query; for a city name it first geocodes the place with OpenStreetMap Nominatim (parameters: query, country, address details) and then returns the cameras closest to it, while for a highway or street such as "I-5" or "Culver Dr" it matches the words against each camera's name and route. Each camera's current snapshot is then loaded through /api/img/<id>.jpg, up to 9 per page. The result is a real, current picture of the roads the person misses. The relay also solves two real-world problems: the API has no CORS headers (so browsers can't call it directly) and a canvas can't export images from another origin (so without relaying the images, "save this moment" couldn't create a PNG). The relay also works out each place's time zone (from its state, and from the cameras' coordinates for states that span two zones) so the page can show the city's local time next to the viewer's. Cameras reporting "dead" are skipped, and each camera's attribution (for example "Camera: SDOT") is kept on the page and in the saved PNG, as the API asks.


### Part 4: Design & accessibility
12. In about a paragraph, describe the design or accessibility principle that your app demonstrates, making sure to justify both **WHY that principle mattered** to prioritize for your app specifically, and HOW that principle is demonstrated in your app's functionality.
I decided to prioritize accessibility and responsive design for this project. For accessibility, since the app is about seeing home, and its content is camera images, a blind or low-vision person would get an empty page without descriptions. Every capture has descriptive alt text ("Capture 3: live traffic camera at 4th Ave & Denny Way. Camera: SDOT."), the numbered camera locations are a labeled <ol>, and the search box is a full ARIA combobox: a screen reader announces how many suggestions there are, the arrow keys move through them, Enter picks one, and Escape closes the list. Focus moves to each new page's heading so screen readers announce it, and prefers-reduced-motion turns off the moving gradient and page fades. As for responsive design, people miss home on their phones as much as on laptops, and nine small pictures would be unreadable if the layout just shrank. On desktop, every moment fills the same-sized block (3x3 for 9 captures, 2x2 for 4, patterned layouts for the other counts) with the numbered list beside it. Under 1100px the list becomes a caption under each capture, under 700px the grid becomes 2 columns, and under 440px it becomes 1 column with full-width buttons. The side margins scale with the window, the form's dropdown and button go full width on phones, and the saved PNG keeps the same layout on every device.

