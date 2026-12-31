# User guide

A step-by-step walk through DemoForge, from a page URL to a link you can send.

## 1. Create a demo

1. Open the tool (<http://localhost:3000>) and paste the **Page URL**.
2. Leave **Output** on *Separate desktop + mobile pages*. Each page is captured by a real desktop browser and a real phone, so mobile looks right.
3. Under **Where the embed goes**, pick a quick position, type a selector, or click **Pick on page**.
4. Paste your embed code under **Your embed**. If all your embeds share one div + script and only the name changes, choose **Tag name only** and enter just the name.
5. Click **Generate demo**.

## 2. Pick the position and remove clutter

<img src="img/picker-light.png" alt="The picker with Desktop and Mobile tabs" width="820">

- Use the **Desktop page** and **Mobile page** tabs. Each page keeps its own position and its own list of removed elements.
- Hover an element, click it, then choose **Before this element** or **After this element**. Press **Use for desktop** (or mobile) to save it.
- Switch to **Remove element** to click banners, pop-ups or leftover ads. They are listed in the side panel and each one has **Undo**.
- **Bigger (parent)** and **Smaller** move the selection up or down the page structure.
- Press **Done** when both pages look right.

## 3. Check the preview

<img src="img/preview-mobile-light.png" alt="Mobile preview" width="820">

Use **Desktop preview** and **Mobile preview** to see both pages. **Open in phone window** opens a phone-sized Chrome window on the computer running the tool. Press **Reload** after changing anything.

## 4. Share a link

1. Click **Deploy to Cloudflare**.
2. Type a **link name** (it becomes `your-name.pages.dev`) and choose an **expiry** of 5 to 60 days, or no expiry.
3. Click **Deploy**. You get three links: the main link (routes phones to the mobile page), `/desktop.html` and `/mobile.html`.

## 5. Manage links

<img src="img/deployed-links-light.png" alt="Deployed links" width="820">

The **Deployed links** tab lists every link with its deploy date, expiry, days left and status. Use **Copy**, **Change expiry**, **Renew** or **Delete**. Expired links are removed from Cloudflare automatically.

## Tips

- If a site shows *Access Denied*, try **More options → Browser → My own Chrome**, or save the page from your browser and use **Upload saved page**.
- Use **[all]** at the end of a selector to remove every match, for example `.promo[all]`.
- Demo files in `output/` are deleted after 24 hours. Published links are not affected.
