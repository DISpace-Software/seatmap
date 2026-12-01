# Casa afternoon offer

The homepage announcement is configured under Restaurant branding → Следобедна оферта. Owners/developers save the enabled flag, percentage and inclusive visit-time range through the existing authenticated, audited branding endpoint. Settings are persisted in the restaurant database's `tenant.branding.v1` AppSetting. No schema migration is required. Deploy the API before the website/admin; older APIs do not persist the new fields.

Defaults: disabled, 15%, 14:00–17:30. Owners choose website, phone, or both booking channels. Enabled campaigns require at least one channel; phone offers require a restaurant phone number. Hiding the banner preserves configuration. Editable additional conditions (up to 2000 characters per language) support Bulgarian, English and Russian; missing translations fall back to Bulgarian. Text is rendered as plain text with preserved line breaks. Channel selection controls the announcement and its calls to action, not booking eligibility enforcement. Times refer to arrival, not booking creation. The site does not hide the banner outside the offer hours because guests can reserve for a later day. Other restaurant sites do not display this Casa-specific component.

This is an announcement and configuration feature, not a billing engine: it does not change order prices, tag bookings, snapshot discounts or apply discounts to bills. Staff apply the advertised discount. Campaign scheduling, exclusions, stacking and reservation-linked discount records are not included.

The native details/summary disclosure supports keyboard and touch, provides the booking action and configured phone number, and scrolls independently of the fixed header. Bulgarian, English and Russian copy and light/dark styling are included. Invalid public settings disable the announcement.

Validation: frontend tests (162), Casa and shared-admin production builds, targeted ESLint, API build. Native browser preview returned a blank surface, so visual desktop/mobile verification remains outstanding. Do not treat generated design mockups as screenshots of this implementation.
