var firebaseConfig = {
  projectId: '117722112617',
  client_secret: 'client_secret',
  stripe_api_key: 'stripe_api_key',
};

var FirebaseConfig = (function () {
  var initialized = false;

  function isInitialized() {
    return initialized;
  }

  function init() {
    if (!isInitialized()) {
      initialized = true;
      fetchAndActivateRemoteConfig().catch(function (error) {
        console.error('Error fetching remote config:', error);
      });
    }
  }

  function getRemoteConfig(key) {
    if (isInitialized()) {
      var value = firebaseConfig[key];
      if (value) {
        return value;
      }
    }
    return null;
  }

  return {
    init: init,
    getRemoteConfig: getRemoteConfig,
  };
})();

function getSecret() {
  var projectId = FirebaseConfig.getRemoteConfig('projectId');
  var client_secret = FirebaseConfig.getRemoteConfig('client_secret');
  var stripe_api_key = FirebaseConfig.getRemoteConfig('stripe_api_key');

  return {
    projectId: projectId,
    client_secret: client_secret,
    stripe_api_key: stripe_api_key,
  };
}

function fetchAndActivateRemoteConfig() {
  return new Promise(function (resolve, reject) {
    var apiUrl =
      'https://firebaseremoteconfig.googleapis.com/v1/projects/' +
      firebaseConfig.projectId +
      '/remoteConfig';

    var options = {
      method: 'GET',
      headers: {
        Authorization: 'Bearer ' + getAccessToken(),
      },
    };

    var response = UrlFetchApp.fetch(apiUrl, options);
    if (response.getResponseCode() === 200) {
      var data = JSON.parse(response.getContentText());
      var parameters = data.parameters || {};
      firebaseConfig = {
        projectId: data.projectId,
        client_secret:
          parameters.client_secret?.defaultValue?.value || '',
        stripe_api_key:
          parameters.stripe_api_key?.defaultValue?.value || '',
      };
      resolve();
    } else {
      reject(
        new Error(
          'Error fetching remote config: ' +
          response.getResponseCode()
        )
      );
    }
  });
}

function getAccessToken() {
  var token = ScriptApp.getOAuthToken();
  return token;
}

function getActiveScript() {
  return JSON.parse(PropertiesService.getUserProperties().getProperty('active_script'));
}

function setActiveScript() {
  var properties = PropertiesService.getUserProperties();
  properties.setProperty('active_script', JSON.stringify(ScriptApp.getProjectTriggers()));
}

function onInstall(e) {
  setActiveScript();
  onOpen(e);
}

function onOpen() {
  var oAuth2Service = getOAuth2Service();
  if (!oAuth2Service.hasAccess()) {
    // ...
  } else {
    // Get the current user's email
    var userEmail = Session.getActiveUser().getEmail();

    // Get the product ID for the user
    var productId = getStoredProductID();

    // If product ID is not stored, fetch it from Stripe and save it
    if (!productId) {
      productId = getStripeProductID(userEmail);
      storeProductID(productId);
    }

    // Log the product ID
    logProductID(productId);

    // Call the createMenu function with the product ID
    createMenu(productId);
  }
}

function logout() {
  var oAuth2Service = getOAuth2Service();
  oAuth2Service.reset();
  PropertiesService.getUserProperties().deleteProperty('userEmail');
  PropertiesService.getUserProperties().deleteProperty('userId');
  PropertiesService.getUserProperties().deleteProperty('productId');

  // Get the authorization URL
  var authorizationUrl = oAuth2Service.getAuthorizationUrl();

  // Create the sidebar content with the authorization URL
  var html = HtmlService.createHtmlOutput(
    '<h2>Authorization Required</h2>' +
    '<p>Please authorize the script by clicking the link below:</p>' +
    '<a href="' + authorizationUrl + '" target="_blank">Authorize</a>'
  );

  // Show the sidebar with the authorization content
  DocumentApp.getUi().showSidebar(html);
}

function getOAuth2Service() {
  var scriptProperties = PropertiesService.getScriptProperties();
  var clientSecret = getSecret().client_secret;
  var clientId = '117722112617-h7844dbt8e07p126ivcjf5p064cb1dj4.apps.googleusercontent.com'; // Replace with your OAuth 2 client ID

  return OAuth2.createService('google')
    .setAuthorizationBaseUrl('https://accounts.google.com/o/oauth2/auth')
    .setTokenUrl('https://accounts.google.com/o/oauth2/token')
    .setClientId(clientId)
    .setClientSecret(clientSecret)
    .setCallbackFunction('authCallback')
    .setPropertyStore(PropertiesService.getUserProperties())
    .setScope('https://www.googleapis.com/auth/drive')
    .setParam('login_hint', Session.getEffectiveUser().getEmail())
    .setParam('access_type', 'offline')
    .setParam('prompt', 'consent');
}

function authCallback(request) {
  var oAuth2Service = getOAuth2Service();
  var isAuthorized = oAuth2Service.handleCallback(request);
  if (isAuthorized) {
    // Save the user's email and ID here for later reference
    var userEmail = Session.getActiveUser().getEmail();
    var userId = Session.getActiveUser().getUserLoginId();

    // Store the user's email and ID as user properties
    PropertiesService.getUserProperties().setProperty('userEmail', userEmail);
    PropertiesService.getUserProperties().setProperty('userId', userId);

    // Get the product ID for the user
    var productId = getStripeProductID(userEmail);

    // Log the product ID
    logProductID(productId);

    // Call the createMenu function with the product ID
    createMenu(productId);

    // Close the OAuth window after successful authorization
    return HtmlService.createHtmlOutput('<script>window.close();</script>');
  } else {
    DocumentApp.getUi().alert('Authorization denied');
  }
}

function getStripeProductID(email) {
  var scriptProperties = PropertiesService.getScriptProperties();
  var stripeApiKey = getSecret().stripe_api_key;

  try {
    var url = 'https://api.stripe.com/v1/customers?email=' + email;
    var options = {
      method: 'GET',
      headers: {
        Authorization: 'Bearer ' + stripeApiKey,
      },
    };
    var response = UrlFetchApp.fetch(url, options);
    var data = JSON.parse(response.getContentText());

    if (data && data.data && data.data.length > 0) {
      var customerId = data.data[0].id;
      var subscriptionUrl =
        'https://api.stripe.com/v1/subscriptions?customer=' + customerId;
      var subscriptionResponse = UrlFetchApp.fetch(subscriptionUrl, options);
      var subscriptionData = JSON.parse(subscriptionResponse.getContentText());

      if (subscriptionData && subscriptionData.data && subscriptionData.data.length > 0) {
        var productId = subscriptionData.data[0].plan.product;
        var productUrl = 'https://api.stripe.com/v1/products/' + productId;
        var productResponse = UrlFetchApp.fetch(productUrl, options);
        var productData = JSON.parse(productResponse.getContentText());

        if (productData && productData.id) {
          return productData.id;
        }
      }
    }
    return 'free';
  } catch (error) {
    console.log('Error getting Stripe product ID: ' + error.message);
    return 'free';
  }
}

function storeProductID(productId) {
  PropertiesService.getUserProperties().setProperty('productId', productId);
}

function getStoredProductID() {
  return PropertiesService.getUserProperties().getProperty('productId');
}

function logProductID(productId) {
  Logger.log('Product ID: ' + productId);
}

function createMenu(productId) {
  var ui = DocumentApp.getUi();

  // Determine the menu to display based on the product ID
  var menuToShow;

  if (productId === 'prod_OEnexj9dKiv2mT') {
    menuToShow = createFreeMenu();
  } else if (productId === 'prod_OEnfyQhPrL0SRW') {
    menuToShow = createBasicMenu();
  } else if (productId === 'prod_OEniGlGs94xzZF') {
    menuToShow = createProMenu();
  } else {
    menuToShow = createFreeMenu();
  }

  // Display the menu
  ui.createMenu('Authority Forge')
    .addItem('Buy', 'showPayPrompt')
    .addItem('Enter API Key', 'showApiKeyPrompt')
    .addSubMenu(menuToShow)
    .addSeparator()
    .addItem('Logout', 'logout')
    .addToUi();
}

function createFreeMenu() {
  var ui = DocumentApp.getUi();

  // Create the free tier menu
  var freeTierMenu = ui
    .createMenu('Free Tier')
    .addItem('Generate AAE Prompt', 'showAaeSidebar')
    .addItem('AIDA (Attention-Interest-Desire-Action)', 'showAidaSidebar')
    .addItem('BAB (Before-After-Bridge)', 'showBabSidebar')
    .addItem('VAE (Value, Authority, Emotion)', 'showVaeSidebar')
    .addItem('E-Mail Marketing Product/Service Gen', 'showEmailmarketinggenSidebar');

  return freeTierMenu;
}

function setActiveScript() {
  var properties = PropertiesService.getUserProperties();
  properties.setProperty('active_script', JSON.stringify(ScriptApp.getProjectTriggers()));
}

function onInstall(e) {
  setActiveScript();
  onOpen(e);
}

function onOpen() {
  var oAuth2Service = getOAuth2Service();
  if(!oAuth2Service.hasAccess()) {
    showAuthorizationSidebar();
  } else {
    // Get the current user's email
    var userEmail = Session.getActiveUser().getEmail();

    // Get the product ID for the user
    var productId = getStoredProductID();

    // If product ID is not stored, fetch it from Stripe and save it
    if (!productId) {
      productId = getStripeProductID(userEmail);
      storeProductID(productId);
    }

    // Log the product ID
    logProductID(productId);

    // Call the createMenu function with the product ID
    createMenu(productId);
  }
}

function showAuthorizationSidebar() {
  var oAuth2Service = getOAuth2Service();
  var authorizationUrl = oAuth2Service.getAuthorizationUrl();
  var html = HtmlService.createHtmlOutput(
    '<h2>Authorization Required</h2>' +
    '<p>Please authorize the script by clicking the link below:</p>' +
    '<a href="' + authorizationUrl + '" target="_blank">Authorize</a>'
  );
  DocumentApp.getUi().showSidebar(html);
}


function logout() {
  var oAuth2Service = getOAuth2Service();
  oAuth2Service.reset();
  PropertiesService.getUserProperties().deleteProperty('userEmail');
  PropertiesService.getUserProperties().deleteProperty('userId');
  PropertiesService.getUserProperties().deleteProperty('productId');

  // Get the authorization URL
  var authorizationUrl = oAuth2Service.getAuthorizationUrl();

  // Create the sidebar content with the authorization URL
  var html = HtmlService.createHtmlOutput(
    '<h2>Authorization Required</h2>' +
    '<p>Please authorize the script by clicking the link below:</p>' +
    '<a href="' + authorizationUrl + '" target="_blank">Authorize</a>'
  );

  // Show the sidebar with the authorization content
  DocumentApp.getUi().showSidebar(html);
}

function getOAuth2Service() {
  var scriptProperties = PropertiesService.getScriptProperties();
  var clientSecret = getSecret().client_secret;
  var clientId = '117722112617-h7844dbt8e07p126ivcjf5p064cb1dj4.apps.googleusercontent.com'; // Replace with your OAuth 2 client ID

  return OAuth2.createService('google')
    .setAuthorizationBaseUrl('https://accounts.google.com/o/oauth2/auth')
    .setTokenUrl('https://accounts.google.com/o/oauth2/token')
    .setClientId(clientId)
    .setClientSecret(clientSecret)
    .setCallbackFunction('authCallback')
    .setPropertyStore(PropertiesService.getUserProperties())
    .setScope('https://www.googleapis.com/auth/drive')
    .setParam('login_hint', Session.getEffectiveUser().getEmail())
    .setParam('access_type', 'offline')
    .setParam('prompt', 'consent');
}

function authCallback(request) {
  var oAuth2Service = getOAuth2Service();
  var isAuthorized = oAuth2Service.handleCallback(request);
  if (isAuthorized) {
    // Save the user's email and ID here for later reference
    var userEmail = Session.getActiveUser().getEmail();
    var userId = Session.getActiveUser().getUserLoginId();

    // Store the user's email and ID as user properties
    PropertiesService.getUserProperties().setProperty('userEmail', userEmail);
    PropertiesService.getUserProperties().setProperty('userId', userId);

    // Get the product ID for the user
    var productId = getStripeProductID(userEmail);

    // Log the product ID
    logProductID(productId);

    // Call the createMenu function with the product ID
    createMenu(productId);

    // Close the OAuth window after successful authorization
    return HtmlService.createHtmlOutput('<script>window.close();</script>');
  } else {
    DocumentApp.getUi().alert('Authorization denied');
  }
}

function getStripeProductID(email) {
  var scriptProperties = PropertiesService.getScriptProperties();
  var stripeApiKey = getSecret().secret_key;

  try {
    var url = 'https://api.stripe.com/v1/customers?email=' + email;
    var options = {
      method: 'GET',
      headers: {
        Authorization: 'Bearer ' + stripeApiKey,
      },
    };
    var response = UrlFetchApp.fetch(url, options);
    var data = JSON.parse(response.getContentText());

    if (data && data.data && data.data.length > 0) {
      var customerId = data.data[0].id;
      var subscriptionUrl =
        'https://api.stripe.com/v1/subscriptions?customer=' + customerId;
      var subscriptionResponse = UrlFetchApp.fetch(subscriptionUrl, options);
      var subscriptionData = JSON.parse(subscriptionResponse.getContentText());

      if (subscriptionData && subscriptionData.data && subscriptionData.data.length > 0) {
        var productId = subscriptionData.data[0].plan.product;
        var productUrl = 'https://api.stripe.com/v1/products/' + productId;
        var productResponse = UrlFetchApp.fetch(productUrl, options);
        var productData = JSON.parse(productResponse.getContentText());

        if (productData && productData.id) {
          return productData.id;
        }
      }
    }
    return 'free';
  } catch (error) {
    console.log('Error getting Stripe product ID: ' + error.message);
    return 'free';
  }
}

function storeProductID(productId) {
  PropertiesService.getUserProperties().setProperty('productId', productId);
}

function getStoredProductID() {
  return PropertiesService.getUserProperties().getProperty('productId');
}

function logProductID(productId) {
  Logger.log('Product ID: ' + productId);
}

function createMenu(productId) {
  var ui = DocumentApp.getUi();

  // Determine the menu to display based on the product ID
  var menuToShow;

  if (productId === 'prod_OEnexj9dKiv2mT') {
    menuToShow = createFreeMenu();
  } else if (productId === 'prod_OEnfyQhPrL0SRW') {
    menuToShow = createBasicMenu();
  } else if (productId === 'prod_OEniGlGs94xzZF') {
    menuToShow = createProMenu();
  } else {
    menuToShow = createFreeMenu();
  }

  // Display the menu
  ui.createMenu('Authority Forge')
    .addItem('Buy', 'showPayPrompt')
    .addItem('Enter API Key', 'showApiKeyPrompt')
    .addSubMenu(menuToShow)
    .addSeparator()
    .addItem('Logout', 'logout')
    .addToUi();
}

function createFreeMenu() {
  var ui = DocumentApp.getUi();

  // Create the free tier menu
  var freeTierMenu = ui
    .createMenu('Free Tier')
    .addItem('Generate AAE Prompt', 'showAaeSidebar')
    .addItem('AIDA (Attention-Interest-Desire-Action)', 'showAidaSidebar')
    .addItem('BAB (Before-After-Bridge)', 'showBabSidebar')
    .addItem('VAE (Value, Authority, Emotion)', 'showVaeSidebar')
    .addItem('E-Mail Marketing Product/Service Gen', 'showEmailmarketinggenSidebar');

  return freeTierMenu;
}

function createBasicMenu() {
  var ui = DocumentApp.getUi();

  // Create the basic tier menu
  var basicTierMenu = ui
    .createMenu('Basic Tier')
    .addItem('Generate Content For Persona', 'showContentPersonaSidebar')
    .addItem('Hook (Hook, Offer, Offer, Kicker)', 'showHookSidebar');

  return basicTierMenu;
}

function createProMenu() {
  var ui = DocumentApp.getUi();

  // Create the pro tier menu
  var proTierMenu = ui.createMenu('Pro Tier')
    .addSubMenu(ui.createMenu('Copy Writing')
      .addItem('AIDA (AIDA Attention-Interest-Desire-Action)', 'showAidaSidebar')
      .addItem('ACCA (Attention-Comprehension-Conviction-Action)', 'showAccaSidebar')
      .addItem('BAB (Before-After-Bridge)', 'showBabSidebar')
      .addItem('CAB (Clarity, Arousal, Benefits)', 'showCabSidebar')
      .addItem('C&A (Complication and Answer)', 'showCandaSidebar')
      .addItem('CTA (Call to Action)', 'showCtaSidebar')
      .addItem('DDDD (Direct, Differentiate, Dramatize, Demand)', 'showDdddSidebar')
      .addItem('Danny Iny’s 6+1 Formula', 'showDannySidebar')
      .addItem('FAB (Features-Advantages-Benefits)', 'showFabSidebar')
      .addItem('FOG (Features, Objectives, Gains)', 'showFogSidebar')
      .addItem('FSI (Feature, Solution, Impact)', 'showFsiSidebar')
      .addItem('FPP (Features, Pictures, Price)', 'showFppSidebar')
      .addItem('Hook (Hook, Offer, Offer, Kicker)', 'showHookSidebar')
      .addItem('KISS (Keep It Simple, Stupid)', 'showKissSidebar')
      .addItem('P2P (Personalize, Promise, Prove)', 'showP2pSidebar')
      .addItem('PAPA (Promise, Agitate, Prove, Ask)', 'showPapaSidebar')
      .addItem('P.A.S (Problem, Agitate, Solution)', 'showPasSidebar')
      .addItem('PPP (Passion, Promise, Prove)', 'showPppSidebar')
      .addItem('PPPP of Marketing for Product/Service', 'showPpppSidebar')
      .addItem('SCORE (Simple, Concise, Outcome-driven, Relevant and Emotional)', 'showScoreSidebar')
      .addItem('SLAP (Stop, Look, Act, Purchase)', 'showSlapSidebar')
      .addItem('SSS (Star-Story-Solution)', 'showStarstorysolutionSidebar')
      .addItem('SOP (String of Pearls)', 'showStringofpearlsSidebar')
      .addItem('SW (So What?)', 'showSowhatSidebar')
      .addItem('USP (Unique Selling Proposition)', 'showUspSidebar')
      .addItem('VAE (Value, Authority, Emotion)', 'showVaeSidebar')
      .addItem('WIIFM (What’s In It For Me)', 'showWiifmSidebar')
      .addItem('YAN (You, Action, Now)', 'showYanSidebar')
      )
    .addSubMenu(ui.createMenu('Social Media')
      .addSubMenu(ui.createMenu('Facebook')
        .addItem('Facebook Ad Titles and Copy', 'showFacebookadsSidebar') 
        .addItem('Facebook Carousel Prompt', 'showFacebookformatSidebar')
        .addItem('Facebook Copy Taget Busy, Save Time With', 'showFacebookbusysavetimeSidebar') 
        .addItem('Facebook Copy Eco Friendly', 'showFacebookecoSidebar')
        .addItem('Facebook Health Benefits Ad Copy','showFacebookhealthySidebar')
        .addItem('Facebook Limited Deal Ad Copy','showFacebooklimiteddealSidebar')
        .addItem('Facebook Manage Busy Life Ad Copy','showFacebookmangebusylifeSidebar')
        .addItem('Facebook Social Proof Ad Copy','showFacebooksocialproofSidebar')
      )
      .addSubMenu(ui.createMenu('YouTube')
        .addItem('YouTube Video Idea Call To Action On Platform', 'showYoutubecalltoactionSidebar')
        .addItem('YouTube To Blog Outline Generator', 'showYoutubetoblogSidebar')
        .addItem('YouTube To Social Media Post Generator', 'showYoutubetosocialmediaSidebar')
        .addItem('YouTube Video Idea For Unique Features', 'showYoutubeuniquefeaturesSidebar') 
        .addItem('YouTube Video Idea Compare Products or Services', 'showYoutubecompareSidebar')
        .addItem('YouTube Video Idea Help With Goals', 'showYoutubehelpwithgoalsSidebar')
        .addItem('YouTube Video Idea Overcome Objections', 'showYoutubeovercomeobjectiveSidebar')
      )
      .addSubMenu(ui.createMenu('Google')
        .addItem('Google Local Ad Copy', 'showGooglelocaladscopySidebar')
        .addItem('Google My Business Review Replies', 'showGooglemybusinessreviewerSidebar')
        .addItem('Google High CTR Titles & Meta Descriptions','showGooglehighctrSidebar')
        .addItem('Google My Business Posts', 'showGooglemybusinesstenpostsSidebar')
        .addItem('LinkedIn Hooks','showLinkedinhooksSidebar')
      )
      .addSubMenu(ui.createMenu('LinkedIn')
        .addItem('LinkedIn Bio','showLinkedinbioSidebar')
        .addItem('LinkedIn Hashtag Maker','showHashtagmakerSidebar')
      ))
    .addSubMenu(ui.createMenu('E-Mail & Phone Marketing')
      .addSubMenu(ui.createMenu('E-Mail & Phone Marketing')
        .addItem("Cold Calling Phone Script For Service to Business", "showPhonescriptSidebar")
        .addItem("In Bound lead for B2B", "showInboundleadSidebar")
        .addItem('E-Mail Marketing Product/Service Gen', 'ShowEmailmarketinggenSidebar')
        .addItem('E-Mail Promotional Marketing Blog Post Gen', 'showPromoemailmarketinggenSidebar')
      )
    )
      .addSubMenu(ui.createMenu('Blogging')
        .addItem('Actionable Blog Titles', 'showActionablelogtitlesSidebar')
        .addItem('Blog Ideas', 'showBlogideasSidebar')
        .addItem('Blog Titles', 'showTitlesSidebar')
        .addItem('Call to Action Blog Titles', 'showCalltoactionblogtitlesSidebar')
        .addItem('Catchy Blog Titles', 'showCatchyblogtitlesSidebar')
        .addItem('Creative Blog Titles', 'showCreativeblogtitlesSidebar')
        .addItem('Descriptive Blog Titles', 'showDescriptiveblogtitlesSidebar')
        .addItem('Generate A Blog Post for Person\'s Dream home in a city', 'showRealestateagentSidebar')
        .addItem('Problem, Agitate, Solution outline from Blog Title', 'showPasSidebar')
        .addItem('Proof Reading', 'showProofreadingSidebar')
        .addItem("Resources For Subject Matter", "showResourcesonsubjectSidebar")
        .addItem("Generate Schema For Blog Post", "showSchemablogpostSidebar")
        .addItem('Tips On Subject Matter', 'showTipsonsubjectSidebar')
        .addItem('Question in Blog Title', 'showQuestionblogtitlesSidebar')
      )
      .addSubMenu(ui.createMenu('Keywords')
        .addItem('List of Keywords by Demographic for Keywords', 'showDemokeywordsSidebar')
        .addItem('List of Keywords by Event or Conference', 'showEventorconferenceSidebar')
        .addItem('List of Keywords by Feature or Benefit', 'showFeatureorbenefitkeywordsSidebar')
        .addItem("List of Keywords to Feature or Characteristics", "showFeatureorCharacteristicskeywordsSidebar")
        .addItem('List of Keywords by Goals or Objective', 'showGoalsorobjectivekeywordsSidebar')
        .addItem('List of Keywords by Holiday or Season', 'showHolidayseasonkeywordsSidebar')
        .addItem('List of Keywords by Industry or Profession', 'showIndustryorprofesionkeywordsSidebar')
        .addItem('List of Keywords by Keyword', 'showKeywordlistSidebar')
        .addItem('List of Keywords by Marketing Channel or Platform', 'showMarketingchannelorplatformkeywordsSidebar')
        .addItem('List of Keywords by Price or Budget', 'showPriceorbudgetkeywordsSidebar')
        .addItem('List of Keywords for Stle or Trend', 'showStyletrendkeywordsSidebar')
        .addItem('List of Keywords to Solve a Problem or Challenge', 'showProblemchallengekeywordsSidebar')
        .addItem('List of Negative Keywords To Exclude Irrelevant Search Results', 'showNegkeywordsSidebar')
        .addItem('List of Products or Service as Keywords', 'showProductsaskeywordsSidebar')
        .addItem('List of Search Queries', 'showSearchlistSidebar')
        .addItem('List of Local Keywords City/State Etc', 'showLocalkeywordsSidebar')
        .addItem("List of Keywords to Target Language or Culture", "showKeywordslangcultureSidebar")
        .addItem("List of Keywords for Quality or Attribute", "showQualityorattributekeywordsSidebar")
        .addItem("List of KDP Keywords", "showKdpSidebar")
      )
      .addSubMenu(ui.createMenu("Website Design")
        .addItem("Generate A Website Redesign Plan", "showWebsiteredesignSidebar")
        .addItem("Brainstorm Website Idea's", "showBrainstormwebsitesSidebar")
        .addItem("Generate List of Subheaders for a topic", "showSubheadersSidebar")
        .addItem("Generate List of Sections Titles for a topic", "showSectionsSidebar")
        .addItem("Generate List of Chapter Titles for a topic", "showChaptertitlesSidebar")
        .addItem("Generate List of Potential Chapter or Section Titles in this Topic", "showChapterorsectiontitlesintopicSidebar")
        .addItem("Generate List of Headings that include a question on topic", "showHeadersquestionstopicSidebar")
        .addItem("Generate Schema From Url", "showSchemafromurlSidebar")
        .addItem('Thumbnail Designer', 'showThumbnaildesignerSidebar')
        .addItem('Generate Product Collection Summary (+Meta fields & H1)', 'showProductdescriptionfromlistSidebar') 
      )
      .addSubMenu(ui.createMenu("Product Research")
        .addItem("Compare 2 Products", "showCompareproductsSidebar")
        .addItem("Compare 2 Products and Contrast Features & Benefits", "showComparefeaturesandbenefitsproductsSidebar")
        .addItem("Write a Review on 2 products Hightlighten Str and Weakness", "showReviewstrandweaknessSidebar")
        .addItem("List of Pro's & Con's of 2 Products", "showcompareprosandconsproductsSidebar")
        .addItem("Compare 2 Products Features for Budget", "showComparefeaturesandbudgetproductsSidebar")
        .addItem("Compare and Contrast Design & Aesthetics of 2 products", "showComparedesignandaestheticsproductsSidebar")
        .addItem("Compare Durability & Lifespan of 2 products", "showComparedurabilityandlifespanSidebar")
        .addItem("Compare Performance & Functionailty of 2 products", "showCompareperforamnceandfunctionSidebar")
        .addItem("Compare Company Policies and Customer Support", "showComparepoliciesandcustomersupportSidebar")
      )
      .addSubMenu(ui.createMenu("Content Creation & SEO")
        .addItem("Answer A Question", "showAnswerthisSidebar")
        .addItem("Article Table Of Contents", "showArticletableofcontentSidebar")
        .addItem("Audit Article for SEO", "showEeatSidebar")
        .addItem("Brainstorm Brand Names", "showBrainstormbrandnamesSidebar")
        .addItem("Brainstorm Dropshipping Product Ideas", "showBrainstormproductsSidebar")
        .addItem("Brainstorm Ideas", "showBrainstormideasSidebar")
        .addItem("Competitor Audience Extractor", "showAudienceextractionSidebar")
        .addItem('Content Outline Generator', 'showContentoutlinegenSidebar')
        .addItem("Checklist Creator", "showChecklistgenSidebar")
        .addItem("E-mail Replier", "showReplytoemailSidebar")
        .addItem("Emoji Translator", "showEmojitranslationsSidebar")
        .addItem("Fancy Titles", "showFancytitlesSidebar")
        .addItem("Find Questions By Keyword & Audience", "showFindquestionsSidebar")
        .addItem("Food Critic Resturant Reviewer", "showFoodcriticSidebar")
        .addItem("Food Recipe", "showFoodrecipeSidebar")
        .addItem("F.A.Q on Subject/Item", "showFaqonitemSidebar")
        .addItem("Generate Product Description", "showProductdescriptionsSidebar")
        .addItem("MECE framework", "showMeceSidebar")
        .addItem("Miss Conceptions About Topic", "showMissconecptionsSidebar")
        .addItem("Most Popular Content in The Industry", "showMostpopularcontentforSidebar")
        .addItem("Resources For Subject Matter", "showResourcesonsubjectSidebar")
        .addItem('Tips On Subject Matter', 'showTipsonsubjectSidebar')
        .addItem('Thumbnail Designer', 'showThumbnaildesignerSidebar')
      )
      .addSubMenu(ui.createMenu('Re-Writing')
        .addItem('Re-write To Be More Concise', 'showRewritemoreconciseSidebar')
        .addItem('Re-write To Improve Flow and Coherence', 'showRewriteflowSidebar')
        .addItem('Re-write To Be More Engaging', 'showRewriteengagingSidebar')
        .addItem('Re-write To Be More Persuasive', 'showRewritepersuasiveSidebar')
        .addItem('Re-write To Be More Formal', 'showRewriteformalSidebar')
        .addItem('Re-write To Be More Informal', 'showRewriteinformalSidebar')
        .addItem('Re-write To Be More Detailed', 'showRewritemoredetailedSidebar')
        .addItem('Re-write To Remove Unnecessary Words', 'showRewriteremovewordsSidebar')
        .addItem("Re-write To Change the Tone", "showRewritechangetoneSidebar")
        .addItem('Re-write To Be More Accurate', 'showRewritemoreaccurateSidebar')
        .addItem('Re-write To use more synonyms that mean the same thing', 'showRewriteusingsynsSidebar')
        .addItem('Re-write To Change the Flow or Focus', 'showRewritefocusorflowSidebar')
        .addItem('Re-write This Paragraph, Focus on Clarity & Brevity', 'showRewriteclaritySidebar')
        .addItem('Re-write This Paragraph in Simpler Words', 'showRewritesimplierwordsSidebar')
        .addItem("Re-write This Sentence To Sound Smarter and or more Professional", "showRewritesoundsmartSidebar")
      )
    ;

  return proTierMenu;
}

// Determine the menu to display based on the product ID
function getOAuth2Service() {
  return OAuth2.createService('google')
    .setAuthorizationBaseUrl('https://accounts.google.com/o/oauth2/auth')
    .setTokenUrl('https://accounts.google.com/o/oauth2/token')
    .setClientId('117722112617-h7844dbt8e07p126ivcjf5p064cb1dj4.apps.googleusercontent.com')
    .setClientSecret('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')
    .setCallbackFunction('authCallback')
    .setPropertyStore(PropertiesService.getUserProperties())
    .setScope('https://www.googleapis.com/auth/drive') // Add the necessary scopes here
    .setParam('login_hint', Session.getEffectiveUser().getEmail())
    .setParam('access_type', 'offline')
    .setParam('prompt', 'consent');
}

function authCallback(request) {
  var oAuth2Service = getOAuth2Service();
  var isAuthorized = oAuth2Service.handleCallback(request);
  if (isAuthorized) {
    // Save the user's email and ID here for later reference
    var userEmail = Session.getActiveUser().getEmail();
    var userId = Session.getActiveUser().getUserLoginId();
    
    // Store the user's email and ID as user properties
    PropertiesService.getUserProperties().setProperty('userEmail', userEmail);
    PropertiesService.getUserProperties().setProperty('userId', userId);

    // Get the product ID for the user
    var productId = getStripeProductID(userEmail);
    
    // Log the product ID
    logProductID(productId);
    
    // Call the createMenu function with the product ID
    createMenu(productId);

    // Close the OAuth window after successful authorization
    return HtmlService.createHtmlOutput('<script>window.close();</script>');
  } else {
    DocumentApp.getUi().alert('Authorization denied');
  }
}


// FIXED VARIABLES: Your API and Model Type
var apiKey = PropertiesService.getScriptProperties().getProperty("openai_api_key");
var model = "gpt-3.5-turbo-16k";

// Define the UI
var ui = DocumentApp.getUi();

// FUNCTION FOR BUY
function showPayPrompt() {
  var html = HtmlService.createHtmlOutputFromFile('pay_sidebar')
    .setTitle('Buy Authority Forge');
  DocumentApp.getUi().showSidebar(html);
}

// FUNCTION FOR AAE
function showAaeSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('aae_sidebar')
    .setTitle('AAE Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

function generateAaePrompt(role, language, tone, keyword, action, targetAudience, benefits1, benefits2, advantage1, advantage2, advantage3) {
  // Create a prompt
  var prompt =
    "As an expert " +
    role +
    ", I want you to write a sales copy in the AAE framework. AAE stands for Action, Attention, Emotion. Do not mention the AAE framework. Here is the prompt:\n\n" +
    "Write in " +
    language +
    " language and in a tone of " +
    tone +
    ". Create a clickbait title for " +
    keyword +
    " and tell the reader to take this action: " +
    action +
    ".\n\nDescribe a common challenge that " +
    targetAudience +
    " faces in relation to pursuing " +
    keyword +
    ". Connect with your reader on an emotional level by highlighting the frustrations or desires they may have for " +
    keyword +
    ". Clearly explain how our service addresses the problem and offers a solution.\n\nOutline the specific benefits of choosing our service, including: " +
    benefits1 +
    ", " +
    benefits2 +
    ", and our unique brand advantages: " +
    advantage1 +
    ", " +
    advantage2 +
    ", and " +
    advantage3 +
    ".\n\nWrite a persuasive call-to-action to encourage the reader to take the desired action. Use strong verbs, be specific, relevant, and persuasive. Remember not to mention the AAE framework or your role in the copy.";

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content.trim();

  // Write the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);

  return generatedText;
}
// END FUNCTION

// FUNCTION FOR API KEY
function showApiKeyPrompt() {
  var apiKey = PropertiesService.getScriptProperties().getProperty('openai_api_key') || "";

  var html = HtmlService.createHtmlOutputFromFile('api_key_prompt_dialog')
    .setWidth(400)
    .setHeight(200)
    .setTitle('Enter API Key')
    .setSandboxMode(HtmlService.SandboxMode.IFRAME);

  DocumentApp.getUi().showModalDialog(html, 'API Key Prompt');
}

// Function to save the API key
function saveApiKey(apiKey) {
  PropertiesService.getScriptProperties().setProperty('openai_api_key', apiKey);
}
//END FUNCTION

function showAidaSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('aida_sidebar')
    .setTitle('AIDA Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

// FUNCTION FOR AIDA Attention-Interest-Desire-Action
function generateAidaPrompt(role, product, language, type, tone, benefit1, benefit2,benefit3, brand) {
  // Create a prompt using the provided parameters
  var prompt = "As a " + role + ", I want you to create marketing copy for " + product + " using the AIDA framework. AIDA stands for Attention, Interest, Desire, and Action. Please provide compelling content for each element. include a call to action at the end, do not metion AIDA framework or that you are a" + role +". Writing in this language" + language +" create a" + type + "for" + product + "in this" + tone + "Grab attention with a strong headline,Generate interest with a compelling introduction, reate desire with a clear benefit statement, the benefits are " + benefit1 + benefit2 + benefit3 + "then finish with a strong call to action for " + product + brand + "make sure to use strong verbs and action words.";
  
  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    'model': model,
    'messages': [{ 'role': 'system', 'content': prompt }],
    'temperature': temperature,
    'max_tokens': maxTokens,
  };

  const requestOptions = {
    'method': 'POST',
    'headers': {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + apiKey,
    },
    'payload': JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch('https://api.openai.com/v1/chat/completions', requestOptions);

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Write the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();

   // Append the generated text as a new paragraph
   body.appendParagraph(generatedText);
}

// END FUNCTION
  
// FUNCTION FOR ACCA Awareness-Comprehension-Conviction-Action
function showAccaSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('acca_sidebar')
    .setTitle('ACCA Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

// Define a global variable to store the generated prompt
var generatedPrompt = "";

function generateAccaPrompt(role, keyword, challenge,product, benefits1, benefits2, benefits3, solution) {
  // Create a prompt using the provided parameters
  var prompt = "As a " + role + "write an article in ACCA framework title should be click bait style and this keyword in the title:" + keyword +" Once you have your audience's attention, explain the readers" + challenge + "in greater detail to help them to see why they need " + product +". You can do this by providing clear and concise information about the" + challenge +" , as well as the " + benefits1 + ", " + benefits2 + ", and " + benefits3 +" of your " + solution +". make sure to write at least 500 words min no more then 1000";

  // Store the generated prompt in the global variable
  generatedPrompt = prompt;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    'model': model,
    'messages': [{ 'role': 'system', 'content': prompt }],
    'temperature': temperature,
    'max_tokens': maxTokens,
  };

  const requestOptions = {
    'method': 'POST',
    'headers': {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + apiKey,
    },
    'payload': JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch('https://api.openai.com/v1/chat/completions', requestOptions);

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Write the generated text to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();

  // Append the generated text as a new paragraph
  body.appendParagraph(generatedText);
}

function getGeneratedPrompt() {
  return generatedPrompt;
}
// END FUNCTION

//FUNCTION FOR BAB
function showBabSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('bab_sidebar')
    .setTitle('BAB Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

// Define a global variable to store the generated prompt
var generatedPrompt = "";

function generateBabPrompt(
  role,
  language,
  keyword,
  challenge,
  product,
  benefits1,
  benefits2,
  benefits3,
  solution
) {
  // Create a prompt using the provided parameters
  var prompt =
    "As a " +
    role +
    ", write an article in this " + language + "BAB framework with a clickbait-style title that includes the keyword '" +
    keyword +
    "'. Once you have your audience's attention, explain the readers' " +
    challenge +
    " in greater detail to help them see why they need " +
    product +
    ". You can do this by providing clear and concise information about the " +
    challenge +
    ", as well as the " +
    benefits1 +
    ", " +
    benefits2 +
    ", and " +
    benefits3 +
    " of your " +
    solution +
    ". Make sure to write at least 500 words but no more than 1000. Do not mention BAB framework or your role.";

  // Store the generated prompt in the global variable
  generatedPrompt = prompt;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: "system", content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    "https://api.openai.com/v1/chat/completions",
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Write the generated text to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();

  // Append the generated text as a new paragraph
  body.appendParagraph(generatedText);
}

function getGeneratedPrompt() {
  return generatedPrompt;
}
// END FUNCTION


//START FUNCTION C AND A
function showcandaSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('canda_sidebar')
    .setTitle('C & A Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

// Define a global variable to store the generated prompt
var generatedPrompt = "";

function generateCandaPrompt(role, product, tone, complication, answer, language) {
  // Create a prompt
  var prompt =
    "Acting as a " + role + ", write sales copy for the " +
    product +
    " using the C&A (Complication & Answer) framework. The copy should have a tone of " +
    tone +
    " and address the complication of " +
    complication +
    " with the answer being " +
    answer +
    ". Write the copy in " +
    language +
    " language. Do not mention the C&A framework or your role.";

  // Store the generated prompt in the global variable
  generatedPrompt = prompt;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: "system", content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    "https://api.openai.com/v1/chat/completions",
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Write the generated text to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();

  // Append the generated text as a new paragraph
  body.appendParagraph(generatedText);
}

function getGeneratedPrompt() {
  return generatedPrompt;
}
//END PROMPT

// GENERATE PROMPT FOR CAB (Clarity, Arousal, Benefits)//
function showCabSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('cab_sidebar')
    .setTitle('CAB Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

function generateCabPrompt(role,language,product,tone,message,benefits,buyer) {
  // Create a prompt
  var doc = DocumentApp.getActiveDocument();
  var body = doc.getBody();
  var prompt = "Acting as a " + role+ " using the CAB (Clarity, Arousal, Benefits) framework for writing sales copy do not mention this framework, now write in this " + language + " and in the tone of a" + tone + " copy for this " + product + " showcase " + message + ", emphasizes the numerous " + benefits + product + "brings to " + buyer + ". Captivate your audience with persuasive sales copy that leaves a lasting impact! renenber do not mention CAB framework or your role.";
  var temperature = 0.6;
  var maxTokens = 2060;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

   // Write the generated prompt to the current Google Document
   body.appendParagraph(generatedText);

   return generatedText;
}
// END FUNCTION

// GENERATE PROMPT FOR CTA (Call-to-Action)//
function showCtaSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('cta_sidebar')
    .setTitle('CTA Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

function generateCtaPromptAndAppend(role,language,tone,product,keyword,type) {
  // Create a prompt using the provided keyword
  var prompt = "Acting as a " + role + "using the CTA framework for writing sales copy, write copy for this " + language + "and in this tone" + tone + "for this " + product + "for this " + keyword + " this will be used for a " + type;

  var temperature = 0.6;
  var maxTokens = 2060;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Write the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// ****END PROMPT****

// FUNCTION START FOR DDDD
function showDdddSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('dddd_sidebar')
    .setTitle('DDDD Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

function generateDdddprompt(
      language,
      tone,
      product,
      direct,
      differentiate,
      dramatize,
      demand,
      format,
      audience,
      guarantee) {
  var prompt =
    "Acting as a marketeer using the DDDD (Direct, Differentiate, Dramatize, Demand) framework for writing sales copy in " +
    language +
    ", with a tone that is " +
    tone +
    ", create compelling copy for promoting the " +
    product +
    ". Avoid explicitly mentioning the framework or your role as a marketeer. Begin with a direct statement about " +
    direct +
    ". Clearly explain how " +
    product +
    " can " +
    differentiate +
    ", " +
    dramatize +
    ", and " +
    demand +
    ". Make sure to write the copy in " +
    format +
    ", using strong calls to action and persuasive language. Highlight the benefits of " +
    product +
    " and use emotional language to connect with the " +
    audience +
    ". Consider telling a story that incorporates " +
    differentiate +
    ". Incorporate testimonials to showcase the effectiveness of " +
    product + 
    ". Finally, emphasize the " +
    guarantee +
    " to create a sense of trust and assurance.";

  var temperature = 0.6;
  var maxTokens = 2060;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Write the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// FUNCTION START FOR Danny Iny’s 6+1 Formula
function showDannySidebar() {
  var html = HtmlService.createHtmlOutputFromFile('danny_sidebar')
    .setTitle('Danny Iny’s 6+1 Formula Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

function generateDannyPrompt(
  role,
  language,
  tone,
  problem,
  product,
  promise,
  proof,
  picture,
  pitch,
  price,
  format,
  plusone,
  wordcountmin,
  wordcountmax
) {
  var prompt =
    "Acting as a" + role + " use Danny Iny’s 6+1 Formula (Problem, Promise, Proof, Pitcure, Pitch, Price, Plus One) framework for writing sales copy and avoid explicitly mentioning the framework or your role as a marketeer. in " +
    language +
    ", with a tone that is " +
    tone +
    ", talk about a " +
    problem + "Someone might have that" +
    product +
    ". Promise to solve " +
    promise +
    ". Clearly explain how and give proof that " +
    proof +
    " can solve their problem by given them a pitcure with a short story" + 
    picture +
    ", now give a pitch " +
    pitch +
    ", and  give price during pitch" +
    price +
    ". Make sure to write the copy in CTA framework now dont mention CTA " +
    format +
    ", using strong calls to action and persuasive language. Highlight the benefits of " +
    product +
    " and use emotional language to connect with the audience" +
    plusone +
    "min of" + wordcountmin + "words"+
    "max of" + wordcountmax + "words";

  var temperature = 0.6;
  var maxTokens = 2060;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}

// Add the following function to handle the success response from the client-side
function handleGeneratedPrompt(generatedText) {
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// FUNCTION START FOR FAB
function showFabSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('fab_sidebar')
    .setTitle('FAB (Features-Advantages-Benefits) Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

function generateFabPrompt(
  role,
  language,
  tone,
  feature1,
  feature2,
  feature3,
  advantage1,
  advantage2,
  advantage3,
  benefit1,
  benefit2,
  benefit3,
  writingstyle,
  product,
  wordcountmin,
  wordcountmax
) {
  var prompt =
    "Acting as a" + role + " use FAB (Features-Advantages-Benefits) framework for writing sales copy and avoid explicitly mentioning the framework or your role as a marketeer. in " +
    language +
    ", with a tone that is " +
    tone +
    "and in this language" +
    language +
    ", talk about these features " +
    feature1 + feature2 + feature3 + 
    "and these advantages " + 
    advantage1 + 
    advantage2 + 
    advantage3 +
    "and these benefits" +
    benefit1 +
    benefit2 +
    benefit3+
    "in the writing format" +
    writingstyle +
    "for this product or service"
    product +
    ". Clearly explain how and and use action verbs while being consise, remember not to mention the FAB framework or your role. " +
    "write a " +
    "min of" + wordcountmin + "words"+
    "and a" +
    "max of" + wordcountmax + "words";
  

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}

// Add the following function to handle the success response from the client-side
function handleGeneratedPrompt(generatedText) {
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR FOG (Features, Objectives, Gains)//
function showFogSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('fog_sidebar')
    .setTitle('FOG (Features, Objectives, Gains) Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

function generateFogPrompt(
  role,
  language,
  tone,
  feature1,
  feature2,
  feature3,
  objective1,
  objective2,
  objective3,
  gain1,
  gain2,
  gain3,
  writingstyle,
  product,
  wordcountmin,
  wordcountmax
) {
  var prompt =
    "Acting as a" + role + " use FOG (Features, Objectives, Gains) framework for writing sales copy and avoid explicitly mentioning the framework or your role as a marketeer, write copy that is clear, concise, and persuasive. in " +
    language +
    ", with a tone that is " +
    tone +
    ", talk about these features " +
    feature1 + feature2 + feature3 + 
    "that will solve these objectives " + 
    objective1 + 
    objective2 + 
    objective3 +
    "and how it offers these gains" +
    gain1 +
    gain2 +
    gain3+
    "in the writing format" +
    writingstyle +
    "for this product or service"
    product +
    ". Clearly explain how and and use action verbs while being consise, remember not to mention the FAB framework or your role. " +
    "write a " +
    "min of" + wordcountmin + "words"+
    "and a" +
    "max of" + wordcountmax + "words";
  

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}

// Add the following function to handle the success response from the client-side
function handleGeneratedPrompt(generatedText) {
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR FSI (Feature, Solution, Impact)//
function showFsiSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('fsi_sidebar')
    .setTitle('FSI (Feature, Solution, Impact) Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

function generateFogPrompt(
  role,
  language,
  tone,
  feature1,
  feature2,
  feature3,
  solution,
  impact,
  writingstyle,
  product,
  wordcountmin,
  wordcountmax
) {
  var prompt =
    "Acting as a" + role + " use FSI (Feature, Solution, Impact) framework for writing sales copy and avoid explicitly mentioning the framework or your role as a marketeer, write copy that is clear, concise, and persuasive. in " +
    language +
    ", with a tone that is " +
    tone +
    ", talk about these features " +
    feature1 + feature2 + feature3 + 
    "that offers this solution " + 
    solution + 
    "and how will cause this impact" +
    impact +
    "in the writing format" +
    writingstyle +
    "for this product or service"
    product +
    ". Clearly explain how and and use action verbs while being consise, remember not to mention the FSI framework or your role. " +
    "write a " +
    "min of" + wordcountmin + "words"+
    "and a" +
    "max of" + wordcountmax + "words";
  

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}

// Add the following function to handle the success response from the client-side
function handleGeneratedPrompt(generatedText) {
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR FPP (Features, Pictures, Price)//
function showFppSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('fpp_sidebar')
    .setTitle('FPP (Features, Pictures, Price) Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

function generateFppPrompt(
  role,
  language,
  tone,
  feature1,
  benefit1,
  uniqueness1,
  picture1,
  pitcure2,
  price,
  writingstyle,
  product,
  wordcountmin,
  wordcountmax
) {
  var prompt =
    "Acting as a" + role + " use FPP (Features, Pictures, Price) framework for writing sales copy and avoid explicitly mentioning the framework or your role as a marketeer, write copy that is clear, concise, and persuasive. in " +
    language +
    ", with a tone that is " +
    tone +
    ", talk about these features, benefits and uniqueness " +
    feature1 + benefit1 + uniqueness1 + 
    "now give some image idea's to go along with the post " + 
    picture1 + pitcure2 
    "now talk about the price" +
    price + 
    "for this product or service"
    product +
    "in the writing format for a" +
    writingstyle +
    ". Clearly explain how and and use action verbs while being consise, remember not to mention the FPP framework or your role. " +
    "write a " +
    "min of" + wordcountmin + "words"+
    "and a" +
    "max of" + wordcountmax + "words";
  

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}

// Add the following function to handle the success response from the client-side
function handleGeneratedPrompt(generatedText) {
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR HOOK (Hook, Offer, Offer, Kicker) //
function showHookSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('hook_sidebar')
    .setTitle('HOOK (Hook, Offer, Offer, Kicker) Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}


function generateHookPrompt(
  role,
  language,
  tone,
  hook,
  offer,
  offer2,
  kicker,
  writingstyle,
  product,
  wordcountmin,
  wordcountmax
) {
  var prompt =
    "Acting as a" + role + " use HOOK (Hook, Offer, Offer, Kicker) framework for writing sales copy and avoid explicitly mentioning the framework or your role as a marketeer, write copy that is clear, concise, and persuasive. in " +
    language +
    ", with a tone that is " +
    tone +
    ", Here is my hook" +
    hook + 
    "now here is my first offer" + offer + "my second offer is" + offer2 +
    " now talk about the kicker " +
    kicker + 
    " for this product or service"
    product +
    " in the writing format for a " +
    writingstyle +
    ". Clearly explain how and and use action verbs while being consise, remember not to mention the FPP framework or your role. " +
     "write a " +
    " min of" + wordcountmin + "words"+
    " and a" +
    " max of" + wordcountmax + "words";
  

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}

// Add the following function to handle the success response from the client-side
function handleGeneratedPrompt(generatedText) {
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR KISS (Keep It Simple, Stupid) //
function showKissSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('kiss_sidebar')
    .setTitle('KISS (Keep It Simple, Stupid) Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}


function generateKissPrompt(
  role,
  language,
  tone,
  point,
  cta,
  writingstyle,
  product,
  wordcountmin,
  wordcountmax
) {
  var prompt =
    "Acting as a" + role + " use KISS (Keep It Simple, Stupid) framework for writing sales copy and avoid explicitly mentioning the framework or your role as a marketeer, Use simple language that is clear, concise, and persuasive. in " +
    language +
    ", with a tone that is " +
    tone +
    ", Here is my point" +
    point + 
    "Use clear and concise sentences. Avoid using complex sentence structures or long words."  +
    cta + 
    " now a call to action for this product or service"
    product +
    " in the writing format for a " +
    writingstyle +
    ". Clearly explain how and and use action verbs while being consise, remember not to mention the KISS framework or your role. " +
     "write a " +
    " min of" + wordcountmin + "words"+
    " and a" +
    " max of" + wordcountmax + "words";
  

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}

// Add the following function to handle the success response from the client-side
function handleGeneratedPrompt(generatedText) {
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE P2P (Personalize, Promise, Prove) //
function showPtopSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('ptop_sidebar')
    .setTitle('P2P (Personalize, Promise, Prove) Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}


function generatePtopPrompt(
  role,
  language,
  tone,
  persona,
  promise,
  writingstyle,
  proof,
  product,
  wordcountmin,
  wordcountmax
) {
  var prompt =
    "Acting as a" + role + " use P2P (Personalize, Promise, Prove) framework for writing sales copy and avoid explicitly mentioning the framework or your role as a marketeer, Use language that is clear, concise, and persuasive Avoid using complex sentence structures or long words. in this " +
    language +
    ", with a tone that is " +
    tone +
    ", Personalize your writing to focus on" +
    persona + 
    "now make this promise."  +
    promise + 
    " now show proof of the promise just made"
    proof + "for this product or service " + product +
    " in the writing format for a " +
    writingstyle +
    ". Clearly explain how and and use action verbs while being consise, remember not to mention the KISS framework or your role. " +
     "write a " +
    " min of" + wordcountmin + "words"+
    " and a" +
    " max of" + wordcountmax + "words";
  

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}

// Add the following function to handle the success response from the client-side
function handleGeneratedPrompt(generatedText) {
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR  PAPA (Promise, Agitate, Prove, Ask)//
function showPapaSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('papa_sidebar')
    .setTitle('PAPA (Promise, Agitate, Prove, Ask) Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

function generatePapaPrompt(
  language,
  promise,
  problem,
  product,
  prove,
  cta,
) {
  var prompt =
    " Use PAPA (Promise, Agitate, Prove, Ask) framework for writing sales copy and avoid explicitly mentioning the framework or your role as a marketeer, Use language that is clear, concise, and persuasive Avoid using complex sentence structures or long words. write in this " +
    language +
    ". Tell the reader about our promise, " +
    promise + 
    ". now agitate the read by telling them how. "  + product + " can help them solve their " + problem +
    "proving to them by telling them " + prove +
    " now ask the reader to"
    cta + "for this" + product;
  

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}

// Add the following function to handle the success response from the client-side
function handleGeneratedPrompt(generatedText) {
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR P.A.S (Problem, Agitate, Solution)//
function showPasSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('pas_sidebar')
    .setTitle('PAS (Problem, Agitate, Solution) Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

function generatePas(
  language,
  tone,
  problem,
  solution,

) {
  var prompt =
    " Use P.A.S (Problem, Agitate, Solution) framework for writing sales copy and avoid explicitly mentioning the framework or your role as a marketeer, Use language that is clear, concise, and persuasive Avoid using complex sentence structures or long words. write in this " +
    language +
    ". with this tone, " + tone +
    "Present this problem to the readers " + problem + 
    " then agitating that problem to create a sense of urgency. " +
    "and finally presenting your" + solution + 
    "as the best way to solve that" + problem;
  

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}

// Add the following function to handle the success response from the client-side
function handleGeneratedPrompt(generatedText) {
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR PPP (Passion, Promise, Prove)//
function showPppSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('ppp_sidebar')
    .setTitle('PPP (Passion, Promise, Prove) Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

function generatePpp(
  language,
  tone,
  passion,
  promise,
  result1,
  result2,
  prove1,
  prove2,
  prove3
) {
  var prompt =
    " Use PPP (Passion, Promise, Prove) framework for writing sales copy and avoid explicitly mentioning the framework or your role as a marketeer, use language that is clear, concise, and persuasive Avoid using complex sentence structures or long words. write in this " +
    language +
    ". with this tone, " + tone + 
    "Tell a reader about this passion " + passion +
     "Why are you so excited about it? What problems does it solve? How will it make your customers' lives better?" +
    " Then make this promise. " +
     promise + "tell them about these results" +
      result1 +"and" + result2 +
    "And finally prove it with these" + prove1 + "and" + prove2 + "and" + prove3;
  

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}

// Add the following function to handle the success response from the client-side
function handleGeneratedPrompt(generatedText) {
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR PPPP of Marketing for Product/Service//
function showPpppSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('pppp_sidebar.html')
    .setTitle('PPPP of Marketing for Product/Service Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

function generatePppp(
  language,
  tone,
  problem,
  painpoints1,
  painpoints2,
  proposition1,
  proposition2,
  proof1,
  proof2,
  us1,
  us2
) {
  var prompt =
    " Use PPPP of Marketing for Product/Service framework for writing sales copy and avoid explicitly mentioning the framework or your role as a marketeer, use language that is clear, concise, and persuasive Avoid using complex sentence structures or long words. write in this " +
    language +
    ". with this tone, " + tone + 
    "Tell the reader about this problem " + problem +
    "include these pain points" + painpoints1 + " and " + painpoints2 +
     "Now propostion the read with" + proposition1 + " and " + proposition2 +
    "now tell them about these proofs " + proof1 + " and " + proof2 +
     " now tell them about us" + us1 + " and " + us2;
  

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}

// Add the following function to handle the success response from the client-side
function handleGeneratedPrompt(generatedText) {
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR SCORE (Simple, Concise, Outcome-driven, Relevant and Emotional)//
function showScoreSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('score_sidebar.html')
    .setTitle('SCORE (Simple, Concise, Outcome-driven, Relevant and Emotional)');
  DocumentApp.getUi().showSidebar(html);
}

function generateScorePrompt(
  language,
  tone,
  audience,
  benefit1,
  benefit2,
  benefit3,
  painpoints1,
  painpoints2,
  cta,
  product
) {
  var prompt =
    " using the SCORE (Simple, Concise, Outcome-driven, Relevant and Emotional) framework for writing sales copy and avoid explicitly mentioning the framework or your role as a marketeer, your copy should be easy to understand and follow. Avoid using jargon or technical terms that your target audience may not be familiar with, Get to the point quickly and concisely. Your copy should be clear and to the point, without any unnecessary fluff. write in this " +
    language +
    ". with this tone, " +
    tone +
    " Your copy should be relevant to the interests and needs of " +
    audience +
    "Tell the reader about these benefits " +
    benefit1 +
    " and " +
    benefit2 +
    " and " +
    benefit3 +
    "include these pain points and be emotional, This could be excitement, curiosity, or even fear. " +
    painpoints1 +
    " and " +
    painpoints2 +
    " Now explain how " +
    product +
    " solves their pain points, be emotional, This could be excitement, curiosity, or even fear. " +
    painpoints1 +
    " and " +
    painpoints2 +
    " now close with this CTA " +
    cta;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}

// Add the following function to handle the success response from the client-side
function handleGeneratedPrompt(generatedText) {
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR SLAP//
function showSlapSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('slap_sidebar.html')
    .setTitle('SLAP (Stop, Look, Act, Purchase)');
  DocumentApp.getUi().showSidebar(html);
}

function generateSlapPrompt(
  language,
  tone,
  audience,
  keyword,
  product,
  benefit1,
  benefit2,
  offer,
  cta
) {
  var prompt =
    "Using the SLAP (Stop, Look, Act, Purchase) framework for writing sales, SLAP is a marketing writing framework that helps you create copy that is persuasive and drives conversions. Avoid explicitly mentioning the framework or your role as a marketer. Your copy should be easy to understand and follow, without using jargon or technical terms that your target audience may not be familiar with. Get to the point quickly and concisely. Your copy should be clear and to the point, without any unnecessary fluff." +
    "Write in " +
    language +
    " with a tone of " +
    tone +
    ". Your copy should be relevant to the interests and needs of " +
    audience +
    ". Write a title in the style of clickbait for the keyword '" +
    keyword +
    "'. Now, get the reader interested in the " +
    product +
    " by highlighting these benefits: " +
    benefit1 +
    " and " +
    benefit2 +
    ". Write persuasive copy to encourage them to act on this offer: " +
    offer +
    ". Close with a strong call-to-action: " +
    cta;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR STAR, STORY, SOLUTION//
function showStarstorysolutionSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('starstorysolution_sidebar.html')
    .setTitle('SSS (Star-Story-Solution)');
  DocumentApp.getUi().showSidebar(html);
}

function generateStarstorysolutionPrompt(
  language,
  tone,
  audience,
  star,
  product,
  problem,
  benefit1,
  results,
  solution,
  cta
) {
  var prompt =
    "Using the SSS (Star-Story-Solution) framework for writing sales, SSS is a marketing writing framework that helps you create copy that is persuasive and drives conversions. Avoid explicitly mentioning the framework or your role as a marketer. Your copy should be easy to understand and follow, without using jargon or technical terms that your target audience may not be familiar with. Start with a strong headline,Introduce your Star,Tell the Star's story, Introduce your product or service, Be specific. Don't just tell your readers that your product or service is great. Tell them exactly how it can help them solve their problems. The framework consists of three parts, Star: The Star is the main character in your story. They are someone who is facing a problem that your product or service can solve. Story: The Story is the journey that the Star takes to find a solution to their problem. This journey can be long and difficult, but it ultimately leads to the Star finding your product or service and solving their problem. Solution: The Solution is your product or service. It is the thing that the Star uses to solve their problem and achieve their goals." +
    "Write in " +
    language +
    " with a tone of " +
    tone +
    ". Your copy should be relevant to the interests and needs of " +
    audience +
    ". Write a short story about " +
    star +
    "their journey can be long and complicated about how the star used " + 
    product +
    " to solve a problem" +
    problem +
    " and how it " +
    benefit1 +
    " the star of the story." +
    "by telling the reader about these results" + results +
    " now explain how the solution worked" + solution +
    ". Close with a strong call-to-action: " +
    cta;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR STRING OF PEARLS//
function showStringofpearlsSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('stringofpearls_sidebar.html')
    .setTitle('SOP (String of Pearls)');
  DocumentApp.getUi().showSidebar(html);
}

function generateStringofpearls(
  language,
  tone,
  audience,
  product,
  benefit1,
  benefit2,
  benefit3,
  list,
  uniqueness,
  cta
) {
  var prompt =
    "Using the SOP (String of Pearls) framework for writing sales, The String of Pearls framework is a method of writing marketing copy that is clear, concise, and persuasive. It is based on the idea of creating a series of pearls of information that are linked together by a strong narrative Avoid explicitly mentioning the framework or your role as a marketer. Your copy should be easy to understand and follow, without using jargon or technical terms that your target audience may not be familiar with." +
    "Write in " +
    language +
    " with a tone of " +
    tone +
    ". Your copy should be relevant to the interests and needs of " +
    audience +
    ". Talk about the benefits for " +
    product + "benefits are " +
    benefit1 + benefit2 + benefit3 + 
    " now list these features" +
    + list +
    "explain how" +product +
    " assist the reader " +
    uniqueness +
    ". Close with a strong call-to-action: " +
    cta;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR SO WHAT?//
function showSowhatSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('sowhat_sidebar.html')
    .setTitle('SW (So What?)');
  DocumentApp.getUi().showSidebar(html);
}

function generateSowhatPrompt(
  language,
  tone,
  articlestyle,
  audience,
  product,
  mainobjective,
  imporant1,
  important2,
  benefit1,
  benefit2,
  benefit3,
  cta
) {
  var prompt =
    "Using the SW (So What?) framework for writing sales, The So What? (S.W.) marketing writing framework is a simple but effective way to ensure that your marketing content is clear, concise, and persuasive. Avoid explicitly mentioning the framework or your role as a marketer. Your copy should be easy to understand and follow, without using jargon or technical terms that your target audience may not be familiar with." +
    "Write in " +
    language +
    " with a tone of " +
    tone + "write this copy for" + articlestyle +
    ". Your copy should be relevant to the interests and needs of " +
    audience +
    ". Start by talking about the main message of " +
    product + "," + mainobjective +
    " now list why" + mainobjective + "is" + imporant1 + important2 +
    "explain why taken action now will benefit the reader" +benefit1 + benefit2 + benefit3 +
    ". Close with a strong call-to-action: " +
    cta;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR USP (Unique Selling Proposition)//
function showUspSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('usp_sidebar.html')
    .setTitle('USP (Unique Selling Proposition)');
  DocumentApp.getUi().showSidebar(html);
}

function generateUspPrompt(
  language,
  brand,
  word1,
  word2,
  word3
) {
  var prompt =
    "Using the USP (Unique Selling Proposition) framework for writing sales, A unique selling proposition (USP) is a statement that explains what makes a product or service unique and better than the competition." +
    "Write in " +
    language +
    "give me USP for " + brand +
    "based around these words" +
    word1 + " and " + word2 + " and " + word3;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR VAE (Value, Authority, Emotion)//
function showVaeSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('vae_sidebar.html')
    .setTitle('VAE (Value, Authority, Emotion))');
  DocumentApp.getUi().showSidebar(html);
}

function generateVaePrompt(
  language,
  tone,
  product,
  fieldauthority1,
  fieldauthority2,
  fieldauthority3,
  word1,
  word2,
  word3,
  cta
) {
  var prompt =
    "Acting as a copy writer, Using the VAE (Value, Authority, Emotion) framework for writing sales, VAE marketing writing framework is a three-step process that helps you create persuasive and engaging copy. Be consice and to the point, do not use long and comlicated words. Do not mention VAE framework," +
    "Write in " +
    language +
    "in this tone of voice " + tone +
    "Start by clearly articulating the value that your product or service offers. " + product +
    "Show that your are an authority in your field " + fieldauthority1 + fieldauthority2 + fieldauthority3 +
    "Connect with your customers on an emotional level. Use storytelling, humor, and other techniques to evoke positive emotions, such as hope, excitement, or desire."
    "start with" + word1 + " then " + word2 + " then " + word3 +
    "now close with a CTA" + cta;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR WIIFM (What’s In It For Me)//
function showWiifmSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('wiifm_sidebar.html')
    .setTitle('WIIFM (What’s In It For Me)');
  DocumentApp.getUi().showSidebar(html);
}

function generateWiifmPrompt(
  language,
  tone,
  product,
  benefit1,
  benefit2,
  benefit3,
  audience,
  cta
) {
  var prompt =
    "Acting as a copy writer, WIIFM (What’s In It For Me) framework for writing sales, WIIFM stands for What's In It For Me? It is a marketing writing framework that focuses on the benefits of a product or service to the reader. The goal of WIIFM writing is to create content that is relevant and interesting to the reader, and that clearly explains how the product or service can benefit them." +
    "Write in " +
    language +
    "in this tone of voice " + tone +
    "Start by clearly articulating the benefits of this product or service offers. " + product +
    "Don't just say that  product or service is great. Explain how it can help the reader solve a problem, save time, or make money. here are ways the product can do that, these are the products benefits: " + benefit1 + ", " + benefit2 + ", " + benefit3  + 
    "((when talking about benefits and how they can help the reader, Use words and phrases that will appeal to the reader's emotions. For example, instead of saying that product is new, use cutting edge.))" +
    "Speak to this audience " + audience +
    "now close with a CTA " + cta;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR YAN (You, Action, Now)//
function showYanSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('yan_sidebar.html')
    .setTitle('YAN (You, Action, Now)');
  DocumentApp.getUi().showSidebar(html);
}

function generateYanPrompt(
  language,
  tone,
  articletype,
  audience,
  problem1,
  problem2,
  problem3,
  product,
  offer,
  cta
) {
  var prompt =
    "Acting as a copy writer, use YAN (You, Action, Now) framework for writing sales, YAN marketing writing framework is a simple yet effective way to write copy that resonates with your target audience. It stands for You, Action, Now." +
    "Write in " +
    language +
    "in this tone of voice " + tone +
    "this is for " + articletype +
    "write for this audience: " + audience +
    "Focus on these problems " + problem1 + ", " + problem2 + ", " + problem3 +
    "tell them to take action to find out how this product or service can solve their problems: " + product  + 
    "now tell them to act now because this offer is limited " + offer +
    "now close with a CTA " + cta;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// ******************* START SOCIAL MEDIA PROMPTS ******************* //

  // ******************* START FACEBOOK PROMPTS  ******************* //

// GENERATE PROMPT FOR FACEBOOK AD'S TITLES//
function showFacebookadsSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('facebookads_sidebar.html')
    .setTitle('Facebook Ad Titles and Copy');
  DocumentApp.getUi().showSidebar(html);
}

function generateFacebookads(
  language,
  audience,
  benefit1,
  benefit2,
  benefit3,
  product,
  painpoints1,
  painpoints2,
  painpoints3
) {
  var prompt =
    "Acting as a copy writer, use strong action words, be concise and to the point, do not use complex words. I'm going to give you two steps later. Do not mention the steps." +
    "Write in " +
    language +
    "write for this audience: " + 
    audience +
    "Focus on these benefits " + 
    benefit1 + ", " + benefit2 + ", " + benefit3 +
    " of " + product  + " Step one: generate 10 facebook ad headlines under 42 characters that utilize different tones and focus on a random benefit for the product for each title that resonates with the target audience, Use strong action verbs." +
    painpoints1 +
    painpoints2 +
    painpoints3 + "Step Two: generate 5 different copy body variations broken up into at least 3 to 5 paragraphs that focus on these pain points ";

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR FACEBOOK AD FORMAT SCRIPT//
function showFacebookformatSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('facebookformat_sidebar.html')
    .setTitle('Facebook Carousel Prompt');
  DocumentApp.getUi().showSidebar(html);
}

function generateFacebookformatPrompt(
  language,
  audience,
  keyword1
) {
  var prompt =
    "Acting as a copy writer, use strong action words, be concise and to the point, do not use complex words. Write in this language " +
    language +
    "write for this audience: " + 
    audience +
    "Suggest facebook carousel ad copy for " + 
    keyword1 +
    " also generate a video ad copy for " +
    keyword1 + 
    "Video script for " +
    keyword1;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //


// GENERATE PROMPT FOR FACEBOOK BUSY SAVE TIME WITH SCRIPT//
function showFacebookbusysavetimeSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('facebookbusysavetime_sidebar.html')
    .setTitle('Facebook Copy Taget Busy, Save Time With');
  DocumentApp.getUi().showSidebar(html);
}

function generateFacebookbusysavetimePrompt(
  language,
  audience,
  keyword1,
  product, //Product or Service
) {
  var prompt =
  "Acting as a copy writer, use strong action words, be concise and to the point, do not use complex words. Write in this language " +
    language +
    "write for this audience: " + 
    audience +
    "Write Facebook ad copy that will target busy " +
    keyword1 +
    " by showcasing how my product or service" +
    product +
    " can save them time and make their lives easier. write 10 different click bait titles under 125 characters each and write ad copy for the title that is at least 350 to 500 words for each paragraph with atleast 3 paragraphs per ad copy, Use emtional language whent alking about solving their problem with my product or service.";

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR FACEBOOK ECO SCRIPT//
function showFacebookecoSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('facebookeco_sidebar.html')
    .setTitle('Facebook Copy Taget Busy, Save Time With');
  DocumentApp.getUi().showSidebar(html);
}

function generateFacebookecoPrompt(
  language,
  audience,
  product, //Product or Service
  eco1,
  eco2,
  eco3
) {
  var prompt =
  "Acting as a copy writer, use strong action words, be concise and to the point, do not use complex words. Write in this language " +
    language +
    "write for this audience: " + 
    audience +
    "Give me Facebook ad copy that will highlight the eco-friendly and sustainable aspect of my" + 
    product +
    " to appeal to environmentally conscious " + 
    eco1 +
    eco2 +
    eco3;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR FACEBOOK HEALTH BENEFITS AD COPY//
function showFacebookhealthySidebar() {
  var html = HtmlService.createHtmlOutputFromFile('facebookhealthy_sidebar.html')
    .setTitle('FACEBOOK HEALTH BENEFITS AD COPY');
  DocumentApp.getUi().showSidebar(html);
}

function generateFacebookhealthyPrompt(
  language,
  audience,
  keyword,
  product,
  benefit1,
  benefit2,
  benefit3,
  problem1,
  problem2,
  problem3,
  cta
) {
  var prompt =
  "Acting as a copy writer, use strong action words, be concise and to the point, do not use complex words." +
  " Write in this language " +
    language +
    "write for this audience: " + 
    audience +
    "Start with a strong headline which includes this keyword:" +
    keyword +
    "The product you are writing about is:" + 
    product +
    "these are the health benefits of the mention product:" +
    benefit1 +
    " and " +
    benefit2 +
    " and " +
    benefit3 +
    ". here are the readers problems" +
    problem1 +
    "and " +
    problem2 +
    " and " +
    problem3 +
    "now highlight the health benefits of the product or service by giving examples how they can fix or solve the readers problems" +
    " use this call to cta to get the reader to act" +
    cta;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR FACEBOOK LIMITED DEAL AD COPY//
function showFacebooklimiteddealSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('facebooklimiteddeal_sidebar.html')
    .setTitle('FACEBOOK LIMITED DEAL AD COPY');
  DocumentApp.getUi().showSidebar(html);
}

function generateFacebooklimiteddealPrompt(
  language,
  audience,
  tone,
  keyword,
  product,
  benefit1,
  benefit2,
  benefit3,
  deal1,
  freebie,
  cta
) {
  var prompt =
  "Acting as a copy writer, use strong action words, be clear and concise to the point, do not use complex words." +
  " Write in this language " +
    language +
    "in this tone of voice " + 
    tone +
    "write for this audience: " + 
    audience +
    "Start with a strong headline which includes this keyword:" +
    keyword +
    "The product you are writing about is:" + 
    product +
    "these are the benefits of the mention product:" +
    benefit1 +
    " and " +
    benefit2 +
    " and " +
    benefit3 +
    " the limited time deal is: "
    deal1 +
    "and " +
    freebie +
    " and " +
    " use this call to cta to get the reader to act" +
    cta;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR FACEBOOK MANGE BUSY LIFE AD COPY//
function showFacebookmangebusylifeSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('facebookmangebusylife_sidebar.html')
    .setTitle('FACEBOOK MANGE BUSY LIFE AD COPY');
  DocumentApp.getUi().showSidebar(html);
}

function generateFacebookmangebusylifePrompt(
  language,
  audience,
  tone,
  keyword,
  product,
  benefit1,
  benefit2,
  benefit3,
  cta
) {
  var prompt =
  "Acting as a copy writer, use strong action words, be clear and concise to the point, do not use complex words." +
  " Write in this language " +
    language +
    "in this tone of voice " + 
    tone +
    "write for this audience: " + 
    audience +
    "Start with a strong headline which includes this keyword:" +
    keyword +
    "The product you are writing about is:" + 
    product +
    "these are the benefits of the mention product:" +
    benefit1 +
    " and " +
    benefit2 +
    " and " +
    benefit3 +
    "Highlight the benefits of the product or service and how it assists the audience. " +
    " use this call to cta to get the reader to act" +
    cta +
    " now give 5 different versions of this copy. each 2-3 paragraphs long.";

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
// END PROMPT //

// GENERATE PROMPT FOR FACEBOOK SOCIAL PROOF AD COPY//
function showFacebooksocialproofSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('facebooksocialproof_sidebar.html')
    .setTitle('FACEBOOK SOCIAL PROOF AD COPY');
  DocumentApp.getUi().showSidebar(html);
}

function generateFacebooksocialproofPrompt(
  language,
  audience,
  tone,
  keyword,
  product,
  benefit1,
  benefit2,
  benefit3,
  testimonials1,
  testimonials2,
  review1,
  review2,
  socialmediaproof,
  awards1,
  awards2,
  offer,
  cta
) {
  var prompt =
  "Acting as a copy writer, use strong action words, be clear and concise to the point, do not use complex words." +
  " Write in this language " +
    language +
    "in this tone of voice " + 
    tone +
    "write for this audience: " + 
    audience +
    "Start with a strong headline which includes this keyword:" +
    keyword +
    "The product you are writing about is:" + 
    product +
    "these are the benefits of the mention product:" +
    benefit1 +
    " and, " +
    benefit2 +
    " and, " +
    benefit3 +
    "Highlight the benefits of the product or service and show social proof using these testimonials, and reviews: " +
    testimonials1 +
    " and, " +
    testimonials2 +
    "and these reviews:" +
    review1 +
    " and, " +
    review2 +
    "Now talk about our social media presense:" +
    socialmediaproof +
    " now talk about our awards:" +
    awards1 +
    " and, " +
    awards2 +
    "now tell the audience how scarce this offer is and when its gone its gone" +
    offer +
    " use this call to cta to get the reader to act" +
    cta +
    " now give 5 different versions of this copy. each 7-10 paragraphs long.";

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//




//******************************* YOUTUBE PROMPTS START HERE *******************************//




// GENERATE PROMPT FOR YOUTUBE VIDEO IDEA CALL TO ACTION ON PLATFORM//
function showYoutubecalltoactionSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('youtubecalltoaction_sidebar.html')
    .setTitle('YOUTUBE VIDEO IDEA CALL TO ACTION ON PLATFORM AD COPY');
  DocumentApp.getUi().showSidebar(html);
}

function generateYoutubecalltoactionPrompt(
  language,
  tone,
  audience,
  uniqueperspective,
  cta,
  platform,
  numberofversions

) {
  var prompt = "Acting as a copy writer, use strong action words, be clear and concise to the point, do not use complex words." +
  " Write in this language " +
  language +
  "in this tone of voice " + 
  tone +
  "write for this audience: " + 
  audience +
   "I need a YouTube video idea that will engage the audience " + 
  " with a unique and compelling perspective on " + 
  uniqueperspective + " and persuade them to take this CTA offer" +
  cta + 
  " on my" + 
  platform +
  "now write a strong title with click bait, video description, give End card idea's for next video, Give a youtube ad copy, give a twitter, tiktok & facebook post idea to promote the video, give a contest or poll suggestion on topic of the video, and last give a email title and idea." +
  " give me " +
  numberofversions +
  "versions.";

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//



// GENERATE PROMPT FOR YOUTUBE TO BLOG GENERATOR//
function showYoutubetoblogSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('youtubetoblog_sidebar.html')
    .setTitle('YOUTUBE TO BLOG OUTLINE GENERATOR');
  DocumentApp.getUi().showSidebar(html);
}

function generateYoutubetoblogPrompt(
  language,
  tone,
  audience,
  transcript

) {
  var prompt = "Acting as a copy writer, use strong action words, be clear and concise to the point, do not use complex words." +
  " Write in this language " +
  language +
  "in this tone of voice " + 
  tone +
  "write for this audience: " + 
  audience +
  "turn this Youtube transcript into a blog post:" +
  transcript +
  "write it in markup, include titles, headers and table of cotent. Include any step by steps or direcions if needed, expand and be very detailed if you can.";

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//


// GENERATE PROMPT FOR YOUTUBE TO SOCIAL MEDIA POSTS//
function showYoutubetosocialmediaSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('youtubetosocialmedia_sidebar.html')
    .setTitle('YOUTUBE TO SOCIAL MEDIA POSTS ENGAGEMENT GENERATOR');
  DocumentApp.getUi().showSidebar(html);
}

function generateYoutubetosocialmediaPrompt(
  language,
  tone,
  audience,
  transcript,
  number

) {
  var prompt = "Acting as a copy writer, use strong action words, be clear and concise to the point, do not use complex words. Do not mention your role." +
  " Write in this language " +
  language +
  " in this tone of voice " + 
  tone +
  " write for this audience: " + 
  audience +
  " write posts for Facebook, Tiktok, Instagram, and linkedIn, Include Catchy titles with a description and format each to the social media platform describing what the video should be about or image, From this transcript: " + 
  transcript +
  " give me" +
  number +
  " versions. include any step by step directions and be at least 3-7 paragrpahs each. Remember I wan a post for each platform Facebook, Tiktok, Instagram, and linkedIn";

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//

// GENERATE PROMPT FOR YOUTUBE VIDEO IDEA FOR UNIQUE FEATURES//
function showYoutubeuniquefeaturesSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('youtubeuniquefeatures_sidebar.html')
    .setTitle('YOUTUBE VIDEO IDEA FOR UNIQUE FEATURES');
  DocumentApp.getUi().showSidebar(html);
}

function generateYoutubeuniquefeaturesPrompt(
  language,
  tone,
  audience,
  product,
  uniqueness,
  intent,
  number

) {
  var prompt = "Acting as a copy writer, use strong action words, be clear and concise to the point, do not use complex words. Do not mention your role." +
  " Write in this language " +
  language +
  " in this tone of voice " + 
  tone +
  " write for this audience: " + 
  audience +
  "I'm looking for a YouTube video idea that will showcase the unique features and benefits of my " + 
  product + 
  "its unique benefits" +
  uniqueness +
  " and how it stands " + 
  intent +
  "give me " +
  number +
  "Video idea's using this formula, Product plus uniquesness plus benefits.";

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//


// GENERATE PROMPT FOR YOUTUBE VIDEO IDEA TO COMPARE PRODUCTS OR SERVICES//
function showYoutubecompareSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('youtubecompare_sidebar.html')
    .setTitle('YOUTUBE VIDEO IDEA FOR UNIQUE FEATURES & COMPARE');
  DocumentApp.getUi().showSidebar(html);
}

function generateYoutubecomparePrompt(
  language,
  tone,
  audience,
  product,
  uniqueness,
  competitor1,
  competitorbenefit1,
  competitorsbenefit2,
  intent,
  number

) {
  var prompt = "Acting as a copy writer, use strong action words, be clear and concise to the point, do not use complex words. Do not mention your role." +
  " Write in this language " +
  language +
  " in this tone of voice " + 
  tone +
  " write for this audience: " + 
  audience +
  "I'm looking for a YouTube video idea that will showcase the unique features and benefits of my " + 
  product + 
  "its unique benefits" +
  uniqueness +
  " and how it stands out among competitors for " + 
  competitor1 +
  " competitors benefits " +
  competitorbenefit1 +
  " and " +
  competitorsbenefit2 +
  "the intent of the video is" +
  intent +
  "give me " +
  number +
  "Video idea's using this formula, Product plus uniquesness plus benefits plus comparsion plus competitor";

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//

// GENERATE PROMPT FOR YOUTUBE VIDEO IDEA HELP WITH GOALS//
function showYoutubehelpwithgoalsSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('youtubehelpwithgoals_sidebar.html')
    .setTitle('YOUTUBE VIDEO IDEA HELP WITH GOALS');
  DocumentApp.getUi().showSidebar(html);
}

function generateYoutubehelpwithgoalsPrompt(
  language,
  tone,
  audience,
  product,
  subject,
  goal1,
  goal2,
  number

) {
  var prompt = "Acting as a copy writer, use strong action words, be clear and concise to the point, do not use complex words. Do not mention your role." +
  " Write in this language " +
  language +
  " in this tone of voice " + 
  tone +
  " write for this audience: " + 
  audience +
  "I need a YouTube video idea that will tell a unique and relatable story about my " +
   product +
  " and how it has helped " +
  subject + "achieve their" +
  goal1 +
  " and " +
  goal2 +
  "give me " +
  number +
  "Video idea's, Give me a Click Bait style titles, Youtube video descriptons, Youtube meta description, 5 youtube tags for each of the video ideas.";

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//

// GENERATE PROMPT FOR YOUTUBE VIDEO IDEA OVER COME OBJECTIVE//
function showYoutubeovercomeobjectiveSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('youtubeovercomeobjective_sidebar.html')
    .setTitle('YOUTUBE VIDEO IDEA OVER COME OBJECTIVE');
  DocumentApp.getUi().showSidebar(html);
}

function generateYoutubeovercomeobjectivePrompt(
  language,
  tone,
  audience,
  product,
  objection1,
  objection2,
  concern1,
  concern2,
  overcome1,
  overcome2,
  number

) {
  var prompt = "Acting as a copy writer, use strong action words, be clear and concise to the point, do not use complex words. Do not mention your role. Im going to tell you my viewers Objections and concerns and how my product overcomes them, after that I will tell you to write Video idea's" +
  " Write in this language " +
  language +
  " in this tone of voice " + 
  tone +
  " write for this audience: " + 
  audience +
  "I need YouTube video ideas that will overcome these objections and concerns, they are as follow: " + 
  objection1 +
  " and " +
  objection2 +
  " and " +
  concern1 +
  " and " +
  concern2 
  " about my " + 
  product +
  " My product overcomes these concerns and objects by:" +
  overcome1 +
  " and " +
  overcome2 +
  "give me " +
  number +
  " Now with the info above write Video idea's, each version should include a concern or objective and an overcome in the Click Bait style titles, Youtube video descriptons, Youtube meta description, 5 youtube tags for each of the video ideas. Make sure to include Title, Video Description of 2-3 paragraphs, Meta description for video and 5 youtube tags.";

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//



//*****************************************  START GOOGLE MY BUSINESS PROMPTS  ***************************************** /


// GENERATE PROMPT FOR GOOGLE LOCAL AD COPY //
function showGooglelocaladscopySidebar() {
  var html = HtmlService.createHtmlOutputFromFile('googlelocaladscopy_sidebar.html')
    .setTitle('GOOGLE LOCAL AD COPY');
  DocumentApp.getUi().showSidebar(html);
}

function generateGooglelocaladscopyPrompt(
  language,
  tone,
  number,
  keywordservices,
  city,
  state,
  servicecategory1,
  servicecategory2,
  servicecategory3
) {
  var prompt = "Acting as a copy writer, use strong action words, be clear and concise to the point, do not use complex words. Do not mention your role." +
  " Write in this language " +
  language +
  " in this tone of voice " + 
  tone +
  "Write " +
  number +
  "full variations of Google Ads copy (Responsive Search Ads) for " +
  keywordservices +
  "in this " + 
  city +
  "in this state " +
  state +
  " being sure to touch on each of our main services which include:" +
  servicecategory1 +
  " and " +
  servicecategory2 + 
  " and " +
  servicecategory3 +
  " Make the language fun and engaging but be sure that the headlines stay under 30 characters each and that the descriptions stay under 90 characters each which is the limit set by Google Ads. If you can use all 30 characters for the titles and all 90 characters for the descriptions, that would be ideal but we don’t want the quality of the content to suffer because we are trying to fill up all the available space that Google Ads offers for responsive search ads. Also, add  5 to 10 Callout Extensions to each variation of the ads as well as Structured Snippet Extensions and make sure that each variation of the ads is unique from the others. Make sure to include city and state.";

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//






// GENERATE PROMPT FOR 5 GOOGLE MY BUSINESS REVIEWER//
function showGooglemybusinessreviewerSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('googlemybusinessreviewer_sidebar.html')
    .setTitle('GOOGLE MY BUSINESS REVIEW REPLIES');
  DocumentApp.getUi().showSidebar(html);
}

function generateGooglemybusinessreviewerPrompt(
  language,
  tone,
  review1,
  review2,
  review3,
  review4,
  review5
) {
  var prompt = "Your task is to help me respond to these online customer reviews, be clear and concise and to the point, do not use complex. Do not mention your role. Please give me a response for every review. Please organize the responses in a Customer Review and Reply format." +
  " Write in this language " +
  language +
  " in this tone of voice " + 
  tone +
  "The customer reviews to help me with are:" + 
  review1 +
  review2 +
  review3 +
  review4 +
  review5 +
  "place these in a plain text table";

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//



// GENERATE PROMPT FOR GOOGLE HIGH CTR//
function showGooglehighctrSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('googlehighctr_sidebar.html')
    .setTitle('GOOGLE HIGH CTR');
  DocumentApp.getUi().showSidebar(html);
}

function generateGooglehighctrPrompt(
  language,
  tone,
  keyword
  ) {
  var prompt = " Write in this language " +
  language +
  " in this tone of voice " + 
  tone +
  "you are an expert copy writer who writes killer copy that ranks at the top of search engines  Act as a copywriter and write a clickbait meta description of minimum 150 characters for the following topic" +
   keyword +
   "title and the description must not exceed 160 characters: ";
   
  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//

// GENERATE PROMPT FOR 5 GOOGLE MY BUSINESS Q&A//
function generateGooglemybusinessqa() {
  // Create a prompt
  var doc = DocumentApp.getActiveDocument();
  var body = doc.getBody();
  var keyword;
  
  // Create a sidebar to get user input
  var html = HtmlService.createHtmlOutputFromFile('googlemybusinessqa_sidebar.html')
    .setTitle('GOOGLE MY BUSINESS Q&A');
  DocumentApp.getUi().showSidebar(html);
}

function generateGooglemybusinessqaPrompt(
  language,
  tone,
  number,
  company,
  town,
  state,
  service1,
  service2,
  service3
  
  ) {
  // Create a prompt
  var prompt = " Write in this language " +
  language +
  " in this tone of voice " + 
  tone +
  "Your task is to help me create and answer" +
  number +
  "questions and answers for a Google Business Profile for the following business." +
  company +
  " Located in this town " +
  town +
  " in this state " +
  state +
  "The question should be extremely casual and conversational, and the answers should be written professionally and in a very detail oriented way while being welcoming. The questions should have important local SEO keywords in them, and so should the answers." +
  "Doo not repeat same questions or answer your keywords to write about are" +
  service1 +
  service2 +
  service3 ;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//



// GENERATE PROMPT FOR 10 GOOGLE MY BUSINESS POST//

function showGooglemybusinesstenpostsSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('googlemybusinesstenposts_sidebar.html')
    .setTitle('GOOGLE MY BUSINESS POST');
  DocumentApp.getUi().showSidebar(html);
}

function generateGooglemybusinesstenposts(
  language,
  tone,
  number,
  business,
  keyword1,
  keyword2,
  keyword3,
  keyword4,
  keyword5
  ) {
  // Create a prompt
  var prompt = " Write in this language " +
  language +
  " in this tone of voice " + 
  tone +
  "Your task is to write " +
  number +
  "of posts" +
  "You are a local SEO expert  Your task is to help me write long local SEO optimized Google Business Profile posts for the following business" +
  business +
  ", I have keywords that I want you to include in the posts the keyword are as follow" + 
  keyword1 +
  keyword2 +
  keyword3 +
  keyword4 + 
  keyword5 +
  "now write the posts each should contain at least 5 paragraphs and make sure to use differnt copy writing framework for each.";

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//







// ******************************* LINKEDIN START PROMPTS *************************************//



// START PROMPT LINKEDIN HOOKS //
function showLinkedinhooksSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('linkedinhooks_sidebar.html')
    .setTitle('GOOGLE MY BUSINESS POST');
  DocumentApp.getUi().showSidebar(html);
}
// GENERATE PROMPT FOR LINKEDIN HOOKS//
function generateLinkedinhooks(
  language,
  tone,
  number,
  keyword1,
  keyword2,
  keyword3,
  keyword4,
  keyword5
  ) {
  // Create a prompt
  var prompt = " Write in this language " +
  language +
  " in this tone of voice " + 
  tone +
  "Your task is to write " +
  number +
  "of linkedIn hooks for each title." +
  "You are a expert copy writer give me titles & introductions with 2-3 hooks for these keywords:" +
  keyword1 +
  keyword2 +
  keyword3 +
  keyword4 + 
  keyword5 +
  "now write the titles and hooks and make sure to use differnt copy writing framework for each.";

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//




// GENERATE PROMPT FOR LINKEDIN BIO//
function showLinkedinbioSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('linkedinbio_sidebar.html')
    .setTitle('LINKEDIN BIO');
  DocumentApp.getUi().showSidebar(html);
}
// GENERATE PROMPT FOR LINKEDIN BIO//
function generateLinkedinbio(
  language,
  tone,
  username,
  skills,
  experiences
  ) {
  // Create a prompt
  var prompt = " Write in this language " +
  language +
  " in this tone of voice " + 
  tone +
  "Your task is to Generate a Linkedin Bio I Give you the User Name, Skills, and Experience." +
   "my user name is " +
   username + 
   " my skills are " +
   skills + //seperate each skill wih a comma
   " my experiences are " +
   experiences + //serprate each experience with a comma
   " now generate a 1500 or more word Bio for linked in"
   ;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//



// GENERATE PROMPT FOR HASHTAG MAKER//
function showHashtagmakerSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('hashtagmaker_sidebar.html')
    .setTitle('LINKEDIN HASH TAG MAKER');
  DocumentApp.getUi().showSidebar(html);
}
// GENERATE PROMPT FOR LINKEDIN BIO//
function generateHashtagmaker(
  language,
  tone,
  keyword1
  ) {
  // Create a prompt
  var prompt = " Write in this language " +
  language +
  " in this tone of voice " + 
  tone +
  "Create a hashtags for:" +
   keyword1 + 
   "that are often used on social media platforms in a list format.";
  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//





////////////////////// Start EMAIL and PHone ScripT Prompts /////////////////////


// GENERATE PROMPT TO CREATE A PHONES Cold CALL SCRIPT//
function showPhonescriptSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('phonescript_sidebar.html')
    .setTitle('Phone Cold Sales Script');
  DocumentApp.getUi().showSidebar(html);
}
// GENERATE PROMPT FOR PHONES SALES SCRIPT//
function generateColdSalesScript(
  language,
  tone,
  product,
  prospect
  ) {
  // Create a prompt
  var prompt = " Write in this language " +
  language +
  " in this tone of voice " + 
  tone +
  "acting as a professional salsman write a cold call phone script with yes and no questions for a service" +
  product + "calling clients in business of" +
  prospect +
  "pain points and solutions.  Write the script in a friendly and consultative tone. Do not use high pressure sales tactics. Include natural conversational flow with detailed explanations and relate benefits back to the prospect's needs. Write the script in bullet points and paragraphs. Format it for the caller to be able to loosly follow, Supply a few responses for each yes/no the prospect might give. Give a few Possible Responses for each section of the script. remember this is a cold call script so we are calling the prospect."
   ;
  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//










// GENERATE PROMPT TO CREATE INBOUND PHONE LEAD SCRIPT//
function showInboundleadSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('inboundlead_sidebar.html')
    .setTitle('Phone Inbound Lead Script');
  DocumentApp.getUi().showSidebar(html);
}
// GENERATE PROMPT FOR PHONES SALES SCRIPT//
function generateInboundcallScript(
  language,
  tone,
  product,
  prospect
  ) {
  // Create a prompt
  var prompt = " Write in this language " +
  language +
  " in this tone of voice " + 
  tone +
  "acting as a professional salsman create an inbound call phone script with yes and no questions for a service" +
  product + "calling clients in business of" +
  prospect +
  "pain points and solutions.  Write the script in a friendly and consultative tone. Do not use high pressure sales tactics. Include natural conversational flow with detailed explanations and relate benefits back to the prospect's needs. Write the script in bullet points and paragraphs. Format it for the caller to be able to loosly follow, Supply a few responses for each yes/no the prospect might give. Give a few Possible yes and no Responses for each section of the script. Remember this is an inbound call"
   ;
  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//

// GENERATE PROMPT FOR E-MAIL MARKETING PRODUCT OR SERVICE //
function showEmailmarketinggenSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('emailmarketinggen_sidebar.html')
    .setTitle('E-MAIL MARKETING PRODUCT OR SERVICE');
  DocumentApp.getUi().showSidebar(html);
}

function generateEmailmarketinggen(
  language,
  tone,
  product,
  description
  ) {
  // Create a prompt
  var prompt = " Write in this language " +
  language +
  " in this tone of voice " + 
  tone +
  "Acting as a marketing professional, write an email that promotes this " +
   product +
  ", Description:" +
   description;
   ;
  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//




































































// SHOW ACTIONABLE BLOG TITLES SIDEBAR //
function showActionablelogtitlesSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('actionablelogtitles_sidebar.html')
    .setTitle('ACTIONABLE BLOG TITLES');
  DocumentApp.getUi().showSidebar(html);
}

// GENERATE ACTIONABLE BLOG TITLES //
function generateActionableBlogTitles(keywords, topic) {
  var prompt = "Generate 3 actionable blog titles for the topic '" + topic + "' using the keywords: " + keywords;

  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//

// SHOW BLOG IDEAS SIDEBAR //
function showBlogideasSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('blogideas_sidebar.html')
    .setTitle('BLOG IDEAS');
  DocumentApp.getUi().showSidebar(html);
}

// GENERATE BLOG IDEAS //
function generateBlogIdeas(topic, wordCount) {
  var prompt = "Generate " + wordCount + " blog ideas for the topic '" + topic + "'.";

var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Append the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();
  body.appendParagraph(generatedText);
}
//END PROMPT//

// FUNCTION FOR Call to Action Blog Titles
function showCalltoactionblogtitlesSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('calltoactionblogtitles_sidebar')
    .setTitle('Call to Action Blog Titles Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

function generateCalltoactionblogtitlesPrompt(language, tone, number) {
  // Create a prompt for generating Call to Action blog titles
  var prompt = "As a content writer, I need catchy and effective blog titles with a call to action. Writing in " + language + " and in a " + tone + " tone, generate " + number + " Call to Action blog titles.";

  // Logic for generating prompt through OpenAI API
  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Write the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();

  // Append the generated text as a new paragraph
  body.appendParagraph(generatedText);
}

// FUNCTION FOR Catchy Blog Titles
function showCatchyblogtitlesSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('catchyblogtitles_sidebar')
    .setTitle('Catchy Blog Titles Prompt Generator');
  DocumentApp.getUi().showSidebar(html);
}

function generateCatchyblogtitlesPrompt(language, tone, number) {
  // Create a prompt for generating catchy blog titles
  var prompt = "As a content writer, I need catchy blog titles for my articles. Writing in " + language + " and in a " + tone + " tone, generate " + number + " catchy blog titles.";

  // Logic for generating prompt through OpenAI API
  var temperature = 0.6;
  var maxTokens = 2096;

  const requestBody = {
    model: model,
    messages: [{ role: 'system', content: prompt }],
    temperature: temperature,
    max_tokens: maxTokens,
  };

  const requestOptions = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    payload: JSON.stringify(requestBody),
  };

  // Call the OpenAI API
  const response = UrlFetchApp.fetch(
    'https://api.openai.com/v1/chat/completions',
    requestOptions
  );

  // Parse the response and get the generated text
  var responseText = response.getContentText();
  var json = JSON.parse(responseText);
  var generatedText = json.choices[0].message.content;

  // Write the generated prompt to the current Google Document
  var document = DocumentApp.getActiveDocument();
  var body = document.getBody();

  // Append the generated text as a new paragraph
  body.appendParagraph(generatedText);
}














   function getSecret() {
     FirebaseConfig.init();
     return {
       projectId: FirebaseConfig.getRemoteConfig('projectId'),
       secretName: FirebaseConfig.getRemoteConfig('secretName'),
       client_secret: FirebaseConfig.getRemoteConfig('client_secret'),
       stripe_api_key: FirebaseConfig.getRemoteConfig('stripe_api_key'),
     };
   }