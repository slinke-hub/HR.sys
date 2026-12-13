// WhatsApp is not connected to a live provider or persisted conversation store.
// Keep the route explicit so a stale deep link cannot display demo records.
(function () {
    window.renderWhatsAppInbox = async function () {
        localStorage.removeItem('whatsapp_inbox_beta');
        const navItem = document.getElementById('navWhatsAppBeta');
        if (navItem) navItem.style.display = 'none';

        return `
            <section class="card" role="status" aria-live="polite">
                <h1>WhatsApp Inbox is not connected</h1>
                <p>A live WhatsApp provider and secure message storage have not been configured. Demo conversations and simulated sending are disabled.</p>
            </section>
        `;
    };
})();
