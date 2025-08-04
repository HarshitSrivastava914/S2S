const express = require("express");
const bodyParser = require("body-parser");
const axios = require("axios");
const useragent = require("express-useragent");
require("dotenv").config();

const app = express();
app.use(bodyParser.json());
app.use(express.static("public"));
app.use(useragent.express());

// Utility: Get correct keys by currency
function getRazorpayCredentials(currency) {
  if (currency && currency.toUpperCase() === "MYR") {
    return {
      key_id: process.env.CURLEC_KEY_ID,
      key_secret: process.env.CURLEC_KEY_SECRET,
    };
  } else {
    return {
      key_id: process.env.INDIAN_KEY_ID,
      key_secret: process.env.INDIAN_KEY_SECRET,
    };
  }
}

//Indian
// const RAZORPAY_KEY_ID = "rzp_test_9JZK9GmeExFtz1";
// const RAZORPAY_KEY_SECRET = "NzzHLen38QeIx5O7bJA1KHRa";

//Intent
// const RAZORPAY_KEY_ID = "rzp_live_Z0UOREZiFYcSqz";
// const RAZORPAY_KEY_SECRET = "cqxvuwfrtpMtek9ddfhPdIQb";

//Curlec
// const RAZORPAY_KEY_ID = "rzp_test_6dUxlFktXvzpE9";
// const RAZORPAY_KEY_SECRET = "llno4p8DIJaZGrS6y5YpeHEn";

const AMOUNT = 100 * 100; // INR 100 in paise

async function createOrder(amount, currency) {
  const creds = getRazorpayCredentials(currency);
  const order = await axios.post(
    "https://api.razorpay.com/v1/orders",
    {
      amount: amount, // should be in smallest unit: paise
      currency: currency,
      receipt: "receipt#S2S",
    },
    {
      auth: {
        username: creds.key_id,
        password: creds.key_secret,
      },
    }
  );

  console.log("--- ORDER CREATED ---");
  console.log(JSON.stringify(order.data, null, 2));

  return order.data.id;
}

async function fetchPaymentStatus(paymentId, currency) {
  const creds = getRazorpayCredentials(currency);
  console.log(currency);
  console.log(creds);
  console.log(`--- FETCHING PAYMENT STATUS FOR: ${paymentId} ---`);
  const url = `https://api.razorpay.com/v1/payments/${paymentId}`;

  const response = await axios.get(url, {
    auth: {
      username: creds.key_id,
      password: creds.key_secret,
    },
  });

  console.log("--- PAYMENT STATUS RESPONSE ---");
  console.log(response.data);
  return response.data;
}

async function handlePayment(paymentPayload) {
  const response = await axios.post(
    "https://api.razorpay.com/v1/payments/create/json",
    paymentPayload,
    {
      auth: {
        username: RAZORPAY_KEY_ID,
        password: RAZORPAY_KEY_SECRET,
      },
    }
  );
  console.log("--- PAYMENT CREATED ---");
  console.log(response.data);

  const paymentId = response.data.razorpay_payment_id;

  await new Promise((resolve) => setTimeout(resolve, 3000));
  const status = await fetchPaymentStatus(paymentId);
  return status;
}

// ----------------------------------------
// UPI INTENT
// ----------------------------------------
app.post("/pay/intent", async (req, res) => {
  if (!req.useragent.isMobile) {
    return res.send("UPI Intent only works on mobile devices.");
  }

  const { amount, currency } = req.body;
  const creds = getRazorpayCredentials(currency);

  // ✅ Validate amount & currency
  const amountInt = parseInt(amount, 10);
  if (isNaN(amountInt) || amountInt <= 0) {
    return res.status(400).json({ error: "Invalid amount" });
  }
  if (!currency) {
    return res.status(400).json({ error: "Currency is required" });
  }

  try {
    const orderId = await createOrder(amountInt, currency);

    const paymentPayload = {
      amount: amountInt,
      currency: currency,
      order_id: orderId,
      email: "gaurav.kumar@example.com",
      contact: "9090909090",
      method: "upi",
      upi: {
        flow: "intent",
      },
      ip: req.ip || "127.0.0.1",
      referer: req.headers.referer || "http://localhost:3000",
      user_agent: req.headers["user-agent"] || "Mozilla/5.0",
      description: "Test payment",
      notes: {
        note_key: "value1",
      },
    };

    const response = await axios.post(
      "https://api.razorpay.com/v1/payments/create/json",
      paymentPayload,
      {
        auth: {
          username: creds.key_id,
          password: creds.key_secret,
        },
      }
    );

    console.log("--- UPI INTENT CREATED ---");
    console.log(response.data);

    const { next, razorpay_payment_id } = response.data;

    const intentUrl = next.find((n) => n.action === "intent")?.url;
    const pollUrl = next.find((n) => n.action === "poll")?.url;

    if (!intentUrl || !pollUrl) {
      return res.send("Could not get intent or poll URL from response.");
    }

    const pspLinks = {
      gpay: intentUrl.replace(/^upi:\/\//, "gpay://upi/"),
      phonepe: intentUrl.replace(/^upi:\/\//, "phonepe://"),
      paytm: intentUrl.replace(/^upi:\/\//, "paytmmp://"),
      fallback: intentUrl,
    };

    res.json({
      message: "Initiate UPI Intent",
      paymentId: razorpay_payment_id,
      pspLinks,
      pollUrl,
    });
  } catch (err) {
    console.error(err.response?.data || err);
    res.send("Error creating UPI Intent");
  }
});

// ----------------------------------------
// UPI COLLECT
// ----------------------------------------
app.post("/pay/collect", async (req, res) => {
  const { vpa } = req.body;
  const { amount, currency } = req.body;
  const creds = getRazorpayCredentials(currency);

  // ✅ Validate amount & currency
  const amountInt = parseInt(amount, 10);
  if (isNaN(amountInt) || amountInt <= 0) {
    return res.status(400).json({ error: "Invalid amount" });
  }
  if (!currency) {
    return res.status(400).json({ error: "Currency is required" });
  }

  try {
    const orderId = await createOrder(amountInt, currency);

    // Call payments API directly instead of handlePayment (optional)
    const response = await axios.post(
      "https://api.razorpay.com/v1/payments/create/json",
      {
        amount: amountInt,
        currency: currency,
        order_id: orderId,
        email: "gaurav.kumar@example.com",
        contact: "9090909090",
        method: "upi",
        vpa: vpa,
        flow: "collect",
      },
      {
        auth: {
          username: creds.key_id,
          password: creds.key_secret,
        },
      }
    );

    const status = response.data;

    console.log("UPI COLLECT STATUS:", status);

    let pollUrl = null;

    // Extract poll URL
    if (status && status.next && Array.isArray(status.next)) {
      const pollAction = status.next.find(
        (n) =>
          n &&
          typeof n.action === "string" &&
          n.action.toLowerCase().trim() === "poll"
      );

      if (pollAction && pollAction.url) {
        pollUrl = pollAction.url;
      }
    }

    if (!pollUrl) {
      console.error("No poll URL found in:", status);
      return res.status(500).json({ error: "No poll URL found" });
    }

    // Send back payment ID and poll URL to frontend
    return res.json({
      paymentId: status.razorpay_payment_id,
      pollUrl: pollUrl,
    });
  } catch (err) {
    console.error("UPI Collect payment error:", err.response?.data || err);
    res.status(500).send("Error creating UPI Collect payment");
  }
});

// ----------------------------------------
// CARD with Native OTP
// ----------------------------------------
app.post("/pay/card", async (req, res) => {
  const { cardNumber, amount, currency } = req.body;
  const creds = getRazorpayCredentials(currency);

  // ✅ Validate amount & currency
  const amountInt = parseInt(amount, 10);
  if (isNaN(amountInt) || amountInt <= 0) {
    return res.status(400).json({ error: "Invalid amount" });
  }
  if (!currency) {
    return res.status(400).json({ error: "Currency is required" });
  }

  try {
    // ✅ Create Order
    const orderId = await createOrder(amountInt, currency);

    // ✅ Build payment payload
    const paymentPayload = {
      amount: amountInt,
      currency: currency,
      order_id: orderId,
      email: "gaurav.kumar@example.com",
      contact: "8299846359",
      method: "card",
      card: {
        number: cardNumber,
        cvv: "014",
        expiry_month: "07",
        expiry_year: "29",
        name: "Test User",
      },
      authentication: {
        authentication_channel: "browser",
      },
      browser: {
        java_enabled: false,
        javascript_enabled: false,
        timezone_offset: 11,
        color_depth: 23,
        screen_width: 1920,
        screen_height: 1080,
      },
      ip: "105.106.107.108",
      referer: "https://merchansite.com/example/paybill",
      user_agent: "Mozilla/5.0",
    };

    // ✅ Create payment
    const response = await axios.post(
      "https://api.razorpay.com/v1/payments/create/json",
      paymentPayload,
      {
        auth: {
          username: creds.key_id,
          password: creds.key_secret,
        },
      }
    );

    console.log("--- CARD PAYMENT CREATED ---");
    console.log(JSON.stringify(response.data, null, 2));

    const { next, razorpay_payment_id } = response.data;

    const redirectUrl = next.find((n) => n.action === "redirect")?.url || null;
    const otpGenerateUrl =
      next.find((n) => n.action === "otp_generate")?.url || null;

    // ✅ Respond to frontend
    res.json({
      paymentId: razorpay_payment_id,
      redirectUrl,
      otpGenerateUrl,
    });
  } catch (err) {
    console.error("--- ERROR CREATING CARD PAYMENT ---");
    console.error(err.response?.data || err);
    res.status(500).send("Error creating Card Payment");
  }
});

// ----------------------------------------
// Poll endpoint for Card Payments
// ----------------------------------------
app.get("/poll/:id", async (req, res) => {
  const currency = req.query.currency;
  console.log("Polling in poll, currency =", currency);

  try {
    const status = await fetchPaymentStatus(req.params.id, currency);
    res.json(status);
  } catch (err) {
    console.error(err.response?.data || err);
    res.status(500).json({ error: "Error fetching payment status" });
  }
});

// ----------------------------------------
// OTP Generate
// ----------------------------------------
app.post("/pay/otp/generate", async (req, res) => {
  const { otpGenerateUrl } = req.body;
  try {
    const response = await axios.post(
      otpGenerateUrl,
      {},
      {
        auth: {
          username: RAZORPAY_KEY_ID,
          password: RAZORPAY_KEY_SECRET,
        },
      }
    );

    console.log("--- OTP GENERATED ---");
    console.log(response.data);

    const otpSubmitUrl = response.data.next.find(
      (n) => n.action === "otp_submit"
    )?.url;

    const otpResendUrl = response.data.next.find(
      (n) => n.action === "otp_resend"
    )?.url;

    res.json({
      otpSubmitUrl,
      otpResendUrl,
    });
  } catch (err) {
    console.error(err.response?.data || err);
    res.send("Error generating OTP");
  }
});

// ----------------------------------------
// OTP Submit
// ----------------------------------------
app.post("/pay/otp/submit", async (req, res) => {
  const { otpSubmitUrl, otp } = req.body;
  try {
    const response = await axios.post(
      otpSubmitUrl,
      `otp=${encodeURIComponent(otp)}`,
      {
        auth: {
          username: RAZORPAY_KEY_ID,
          password: RAZORPAY_KEY_SECRET,
        },
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
      }
    );

    console.log("--- OTP SUBMITTED ---");
    console.log(response.data);
    res.json({ success: true, response: response.data });
  } catch (err) {
    console.error(err.response?.data || err);
    res.send("Error submitting OTP");
  }
});

// ----------------------------------------
// OTP Resend
// ----------------------------------------
app.post("/pay/otp/resend", async (req, res) => {
  const { otpResendUrl } = req.body;
  try {
    const response = await axios.post(
      otpResendUrl,
      {},
      {
        auth: {
          username: RAZORPAY_KEY_ID,
          password: RAZORPAY_KEY_SECRET,
        },
      }
    );

    console.log("--- OTP RESENT ---");
    console.log(response.data);
    res.json({ success: true });
  } catch (err) {
    console.error(err.response?.data || err);
    res.send("Error resending OTP");
  }
});

// ----------------------------------------
// Netbanking, Wallet, FPX — untouched
// ----------------------------------------

app.post("/pay/netbanking", async (req, res) => {
  const { bankCode } = req.body;

  const { amount, currency } = req.body;
  const creds = getRazorpayCredentials(currency);

  // ✅ Validate amount & currency
  const amountInt = parseInt(amount, 10);
  if (isNaN(amountInt) || amountInt <= 0) {
    return res.status(400).json({ error: "Invalid amount" });
  }
  if (!currency) {
    return res.status(400).json({ error: "Currency is required" });
  }

  try {
    const orderId = await createOrder(amountInt, currency);

    // 🔑 Build payload
    const paymentPayload = {
      amount: amountInt,
      currency: currency,
      order_id: orderId,
      email: "gaurav.kumar@example.com",
      contact: "9090909090",
      method: "netbanking",
      bank: bankCode,
    };

    // 🔑 Call Razorpay Payments API directly
    const response = await axios.post(
      "https://api.razorpay.com/v1/payments/create/json",
      paymentPayload,
      {
        auth: {
          username: creds.key_id,
          password: creds.key_secret,
        },
      }
    );

    console.log("--- NETBANKING PAYMENT CREATED ---");
    console.log(response.data);

    const status = response.data;

    let redirectUrl = null;

    if (status && status.next) {
      const next = Array.isArray(status.next)
        ? status.next
        : JSON.parse(status.next);

      const redirectAction = next.find(
        (n) =>
          n &&
          typeof n.action === "string" &&
          n.action.toLowerCase().trim() === "redirect"
      );

      if (redirectAction && redirectAction.url) {
        redirectUrl = redirectAction.url;
      }
    }

    if (!redirectUrl) {
      console.error("No redirect URL found in:", status);
      return res.status(500).json({ error: "No redirect URL found" });
    }

    return res.json({
      paymentId: status.razorpay_payment_id,
      redirectUrl,
    });
  } catch (err) {
    console.error("Netbanking payment error:", err.response?.data || err);
    res.status(500).send("Error creating Netbanking payment");
  }
});

app.post("/pay/wallet", async (req, res) => {
  const { wallet } = req.body;

  const { amount, currency } = req.body;
  const creds = getRazorpayCredentials(currency);

  // ✅ Validate amount & currency
  const amountInt = parseInt(amount, 10);
  if (isNaN(amountInt) || amountInt <= 0) {
    return res.status(400).json({ error: "Invalid amount" });
  }
  if (!currency) {
    return res.status(400).json({ error: "Currency is required" });
  }

  try {
    const orderId = await createOrder(amountInt, currency);

    // ✅ Direct Razorpay S2S API call inline
    const response = await axios.post(
      "https://api.razorpay.com/v1/payments/create/json",
      {
        amount: amountInt,
        currency: currency,
        order_id: orderId,
        email: "gaurav.kumar@example.com",
        contact: "9090909090",
        method: "wallet",
        wallet: wallet,
      },
      {
        auth: {
          username: creds.key_id,
          password: creds.key_secret,
        },
      }
    );

    console.log("WALLET PAYMENT CREATED ---");
    console.log(response.data);

    const status = response.data;

    let redirectUrl = null;

    if (status && status.next) {
      const next = Array.isArray(status.next)
        ? status.next
        : JSON.parse(status.next);

      const redirectAction = next.find(
        (n) =>
          n &&
          typeof n.action === "string" &&
          n.action.toLowerCase().trim() === "redirect"
      );

      if (redirectAction && redirectAction.url) {
        redirectUrl = redirectAction.url;
      }
    }

    if (!redirectUrl) {
      console.error("No redirect URL found in:", status);
      return res.status(500).json({ error: "No redirect URL found" });
    }

    return res.json({
      paymentId: status.razorpay_payment_id,
      redirectUrl,
    });
  } catch (err) {
    console.error("Wallet payment error:", err.response?.data || err);
    res.status(500).send("Error creating Wallet payment");
  }
});

app.post("/pay/fpx", async (req, res) => {
  const { amount, currency } = req.body;
  const creds = getRazorpayCredentials(currency);

  // ✅ Validate amount & currency
  const amountInt = parseInt(amount, 10);
  if (isNaN(amountInt) || amountInt <= 0) {
    return res.status(400).json({ error: "Invalid amount" });
  }
  if (!currency) {
    return res.status(400).json({ error: "Currency is required" });
  }
  try {
    const orderId = await createOrder(amountInt, currency);

    // ✅ Direct Razorpay S2S API call here instead of handlePayment()
    const response = await axios.post(
      "https://api.razorpay.com/v1/payments/create/json",
      {
        amount: amountInt,
        currency: currency,
        order_id: orderId,
        email: "gaurav.kumar@example.com",
        contact: "9090909090",
        method: "fpx",
        bank: "HDFC",
      },
      {
        auth: {
          username: creds.key_id,
          password: creds.key_secret,
        },
      }
    );

    console.log("FPX PAYMENT CREATED ---");
    console.log(response.data);

    const status = response.data;

    let redirectUrl = null;

    if (status && status.next) {
      const next = Array.isArray(status.next)
        ? status.next
        : JSON.parse(status.next);

      const redirectAction = next.find(
        (n) =>
          n &&
          typeof n.action === "string" &&
          n.action.toLowerCase().trim() === "redirect"
      );

      if (redirectAction && redirectAction.url) {
        redirectUrl = redirectAction.url;
      }
    }

    if (!redirectUrl) {
      console.error("No redirect URL found in:", status);
      return res.status(500).json({ error: "No redirect URL found" });
    }

    return res.json({
      paymentId: status.razorpay_payment_id,
      redirectUrl,
    });
  } catch (err) {
    console.error("FPX payment error:", err.response?.data || err);
    res.status(500).send("Error creating FPX Payment");
  }
});

// ----------------------------------------
const PORT = 3000;
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
