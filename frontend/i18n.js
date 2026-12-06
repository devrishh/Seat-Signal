/* Seat Signal in Hindi.
   The app writes its interface in English; this layer swaps the words for Hindi as they appear,
   without touching how pages are built. Exact phrases come from a list; sentences that carry
   numbers, times or stop names come from patterns, which keep those parts as they are. Stop and
   route names stay as they are written on Delhi's buses and boards, because there is no official
   Hindi list of stop names. Switching back to English restores every original word. */
(function () {
  const LV = { Comfortable: "आरामदायक", Moderate: "मध्यम", Busy: "भीड़", Packed: "खचाखच" };
  const lv = (w) => LV[w] || LV[w[0].toUpperCase() + w.slice(1)] || w;
  const CR = { "seats free": "सीटें खाली", "few seats": "कुछ सीटें", "standing room": "खड़े होने की जगह", packed: "खचाखच" };
  const cr = (w) => CR[w.toLowerCase()] || w;
  const CRX = "(Seats free|Few seats|Standing room|Packed|seats free|few seats|standing room|packed)";
  const DAY = { Weekday: "कार्यदिवस", Saturday: "शनिवार", "Sunday or holiday": "रविवार या छुट्टी", Sun: "रवि", Sat: "शनि",
    Mon: "सोम", Tue: "मंगल", Wed: "बुध", Thu: "गुरु", Fri: "शुक्र", weekday: "कार्यदिवस" };
  const MON = { Oct: "अक्टूबर", October: "अक्टूबर", Nov: "नवंबर", November: "नवंबर" };
  const min = (n) => `${n} मिनट`;

  const EXACT = {
    // navigation and chrome
    "Home": "होम", "Plan a trip": "यात्रा प्लान करें", "Best time": "सही समय", "Routes": "रूट", "Stops": "स्टॉप",
    "How we know": "हम कैसे जानते हैं", "Plan": "प्लान", "Live": "लाइव", "Planned": "प्लान किया", "live": "लाइव",
    "Show me around": "ऐप दिखाएँ", "Switch to night mode": "रात का मोड चालू करें", "Switch to day mode": "दिन का मोड चालू करें",
    "Change day and time": "दिन और समय बदलें", "Main": "मुख्य",
    // home
    "Where are you going?": "आप कहाँ जा रहे हैं?", "From": "कहाँ से", "To": "कहाँ तक", "Swap": "अदला-बदली",
    "Show buses": "बसें दिखाएँ", "Try": "आज़माएँ", "Search a stop": "स्टॉप खोजें", "Matching stops": "मिलते-जुलते स्टॉप",
    "Delhi bus crowd index ·": "दिल्ली बस भीड़ सूचकांक ·", "Delhi bus crowd index · live": "दिल्ली बस भीड़ सूचकांक · लाइव",
    "out of 100": "100 में से", "Tap or drag the line to see any time": "कोई भी समय देखने के लिए लाइन पर टैप करें या खींचें",
    "Back to now": "अभी पर लौटें", "See crowding now": "अभी की भीड़ देखें", "Delhi metro crowd index ·": "दिल्ली मेट्रो भीड़ सूचकांक ·", "Delhi metro crowd index · live": "दिल्ली मेट्रो भीड़ सूचकांक · लाइव",
    "See every line": "सभी लाइनें देखें", "Busiest lines right now": "अभी सबसे ज़्यादा भीड़ वाली लाइनें", "Calmest lines right now": "अभी सबसे कम भीड़ वाली लाइनें",
    "Delhi metro crowd index through the day. Use the arrow keys to read any time.": "दिन भर दिल्ली मेट्रो भीड़ सूचकांक। कोई भी समय देखने के लिए ऐरो कुंजियाँ दबाएँ।", "What would you like to do?": "आप क्या करना चाहेंगे?",
    "Take the tour": "ऐप का परिचय देखें", "Buses between two stops, with crowding": "दो स्टॉप के बीच बसें, भीड़ के साथ",
    "Best time to travel": "यात्रा का सही समय", "When your trip is calmest": "कब आपकी यात्रा में सबसे कम भीड़ है",
    "Crowd right now": "अभी की भीड़", "How busy Delhi's buses are": "दिल्ली की बसों में कितनी भीड़ है",
    "Find a route": "रूट खोजें", "Look up any bus number": "कोई भी बस नंबर देखें", "Stop information": "स्टॉप की जानकारी",
    "Every bus at a stop": "एक स्टॉप की हर बस", "Seats free": "खाली सीटें", "Big routes with room right now": "बड़े रूट जिनमें अभी जगह है",
    "Recent trips": "हाल की यात्राएँ", "Your searches will appear here": "आपकी खोजें यहाँ दिखेंगी", "Trips you searched before": "पहले खोजी गई यात्राएँ",
    "The data behind every number": "हर आँकड़े के पीछे का डेटा", "Busiest right now": "अभी सबसे ज़्यादा भीड़",
    "See all": "सब देखें", "Better chance of a seat": "सीट मिलने की बेहतर संभावना",
    "Delhi bus crowd index through the day. Use the arrow keys to read any time.": "दिन भर दिल्ली बस भीड़ सूचकांक। कोई भी समय देखने के लिए ऐरो कुंजियाँ दबाएँ।",
    "Crowd index through the day": "दिन भर का भीड़ सूचकांक",
    "About as busy as half an hour before.": "आधे घंटे पहले जितनी ही भीड़।",
    "Calmer than half an hour before.": "आधे घंटे पहले से कम भीड़।", "Busier than half an hour before.": "आधे घंटे पहले से ज़्यादा भीड़।",
    // when dialog
    "When are you travelling?": "आप कब यात्रा कर रहे हैं?",
    "Seat Signal follows the current time by default. Choose another day or time to plan ahead.": "Seat Signal अपने-आप मौजूदा समय दिखाता है। पहले से प्लान करने के लिए कोई और दिन या समय चुनें।",
    "Mon": "सोम", "Tue": "मंगल", "Wed": "बुध", "Thu": "गुरु", "Fri": "शुक्र", "Sat": "शनि", "Sun": "रवि",
    "Planning a trip in Delhi?": "दिल्ली में सफ़र की योजना बना रहे हैं?",
    "You seem to be outside Delhi right now. Tell us where your trip starts and we'll make the route easy.": "लगता है आप अभी दिल्ली से बाहर हैं। बताइए आपका सफ़र कहाँ से शुरू होगा, हम रास्ता आसान कर देंगे।",
    "DTC buses, with how full they get": "DTC बसें, और उनमें कितनी भीड़ होती है",
    "Every metro line and station": "हर मेट्रो लाइन और स्टेशन",
    "Choose where to start": "शुरुआत की जगह चुनें",
    "Not now": "अभी नहीं",
    "See the stop": "स्टॉप देखें",
    "Close": "बंद करें",
    "Loading this bus…": "यह बस लोड हो रही है…", "This bus is no longer in the live feed.": "यह बस अब लाइव फ़ीड में नहीं है।",
    "Live buses coming": "आती हुई लाइव बसें", "Plan a bus or metro trip: Saathi fills it in and shows the trips.": "बस या मेट्रो यात्रा बनाएँ: साथी उसे भर देता है और यात्राएँ दिखाता है।", "Answer about a trip: will I get a seat, how crowded, how long, the fare, when the next bus or train comes, the calmest time to leave.": "यात्रा के बारे में जवाब: सीट मिलेगी या नहीं, कितनी भीड़, कितना समय, किराया, अगली बस या ट्रेन कब आएगी, निकलने का सबसे शांत समय।", "Show the next trains at a metro station, and open the crowd map, metro lines, bus routes, and stops.": "मेट्रो स्टेशन की अगली ट्रेनें दिखाएँ, और भीड़ का नक्शा, मेट्रो लाइनें, बस रूट और स्टॉप खोलें।", "Saathi only helps with bus and metro trips in Delhi and with this app. It doesn't answer other questions. Its answers come from the same data as the trip page.": "साथी सिर्फ़ दिल्ली की बस और मेट्रो यात्रा और इस ऐप में मदद करता है। यह दूसरे सवालों के जवाब नहीं देता। इसके जवाब उसी डेटा से आते हैं जो यात्रा पेज में है।", "Rajiv Chowk to Saket by metro": "राजीव चौक से साकेत मेट्रो से", "Will I get a seat from CP to Dwarka by bus?": "क्या CP से द्वारका बस में सीट मिलेगी?", "Next train at Rajiv Chowk": "राजीव चौक पर अगली ट्रेन", "Best time to leave from Nehru Place to CP": "नेहरू प्लेस से CP के लिए निकलने का सबसे अच्छा समय", "Show the crowd map": "भीड़ का नक्शा दिखाएँ", "Start a new chat": "नई बातचीत शुरू करें", "Will I get a seat?": "क्या सीट मिलेगी?", "How crowded is it?": "कितनी भीड़ है?", "What's the fare?": "किराया कितना है?", "When is the next one?": "अगली कब आएगी?", "Best time to leave": "निकलने का सबसे अच्छा समय", "One question at a time, please.": "कृपया एक बार में एक ही सवाल पूछें।", "Ask one question at a time. Saathi answers each one from the trip on your screen.": "एक बार में एक ही सवाल पूछें। साथी हर सवाल का जवाब आपकी स्क्रीन की यात्रा से देता है।", "Saathi": "साथी", "Your trip helper": "आपका यात्रा साथी", "Open Saathi, the trip helper": "साथी खोलें, आपका यात्रा साथी", "What can I ask?": "मैं क्या पूछ सकता हूँ?", "What Saathi can do": "साथी क्या कर सकता है", "Saathi fills in your trip on the Plan page, then the page shows the buses or metro and how crowded they are.": "साथी प्लान पेज पर आपकी यात्रा भर देता है, फिर पेज बसें या मेट्रो और उनकी भीड़ दिखाता है।", "Try saying": "ऐसे बोलकर देखें", "Good to know": "ध्यान रखें", "Type, or tap the mic and speak, in Hindi, English or a mix.": "हिंदी, अंग्रेज़ी या दोनों मिलाकर लिखें, या माइक दबाकर बोलें।", "Saathi only helps with bus and metro trips in Delhi. It can't answer other questions, and it doesn't know live times or crowds. The trip page shows those.": "साथी सिर्फ़ दिल्ली की बस और मेट्रो यात्रा में मदद करता है। यह दूसरे सवालों के जवाब नहीं देता, और लाइव समय या भीड़ नहीं जानता। वो यात्रा पेज दिखाता है।", "Namaste! I'm Saathi. Tell me where you're going, in Hindi or English.": "नमस्ते! मैं साथी हूँ। बताइए कहाँ जाना है, हिंदी या अंग्रेज़ी में।", "Ask in Hindi or English": "हिंदी या अंग्रेज़ी में पूछें", "Listening…": "सुन रहा हूँ…", "Your message": "आपका संदेश", "Send": "भेजें", "The assistant isn't set up yet.": "साथी अभी चालू नहीं है।", "That's a lot of messages. Try again in a few minutes.": "बहुत सारे संदेश हो गए। कुछ मिनट बाद फिर कोशिश करें।", "The assistant couldn't answer just now. Try again.": "साथी अभी जवाब नहीं दे सका। फिर कोशिश करें।", "That message is too long.": "यह संदेश बहुत लंबा है।", "Plan for the first train, or see the buses.": "पहली ट्रेन के लिए योजना बनाएँ, या बसें देखें।", "Next trains": "अगली ट्रेनें", "Timetable": "समय सारणी", "Next trains · timetable": "अगली ट्रेनें · समय सारणी", "No more trains today": "आज और ट्रेनें नहीं हैं", "No trains from this station.": "इस स्टेशन से कोई ट्रेन नहीं है।", "From the DMRC timetable, not live train positions.": "DMRC की समय सारणी से, ट्रेनों की लाइव स्थिति नहीं।", "From the DMRC weekday timetable, not live positions. Weekend trains may run less often.": "DMRC की कार्यदिवस समय सारणी से, लाइव स्थिति नहीं। सप्ताहांत में ट्रेनें कम चल सकती हैं।", "The next train's run, from the timetable": "अगली ट्रेन का सफ़र, समय सारणी से", "No train on this stretch now.": "इस हिस्से में अभी कोई ट्रेन नहीं है।", "This bus is at your stop": "यह बस आपके स्टॉप पर है", "This bus is arriving at your stop": "यह बस आपके स्टॉप पर आ रही है", "A bus is on its way to your stop": "एक बस आपके स्टॉप की ओर आ रही है", "Check live route": "लाइव रूट देखें", "At the stop now": "अभी स्टॉप पर है", "Route": "रूट", "Schedule": "समय-सारणी", "Here now": "अभी यहाँ", "Expected times, from the usual ride times now": "अनुमानित समय, अभी के आम सफ़र-समय से",
    "We can't place this bus on its route right now.": "अभी पता नहीं चल रहा कि यह बस अपने रूट पर कहाँ है।",
    "Street view could not load. Check your connection and try again.": "स्ट्रीट व्यू लोड नहीं हुआ। अपना कनेक्शन जाँचें और फिर कोशिश करें।",
    "Heavy traffic right now.": "अभी भारी ट्रैफ़िक है।",
    "A bike or bike taxi can slip through it. Choose Bike under Change to see the times.": "बाइक या बाइक टैक्सी इसमें से जल्दी निकल सकती है। समय देखने के लिए “बदलें” में बाइक चुनें।",
    "Traffic is so slow that walking is quicker.": "ट्रैफ़िक इतना धीमा है कि पैदल जल्दी पहुँचेंगे।",
    "Drive time from Google Maps, with traffic": "Google Maps से ड्राइव का समय, ट्रैफ़िक के साथ",
    "Ride time from Google Maps, with traffic": "Google Maps से बाइक का समय, ट्रैफ़िक के साथ",
    "Change": "बदलें", "App picks": "ऐप चुने", "Walk": "पैदल", "Cycle": "साइकिल", "Auto": "ऑटो", "Bike": "बाइक", "Car or drop": "कार या छोड़ने आएँ",
    "Getting to and from the stop": "स्टॉप तक आना-जाना",
    "You're outside Delhi. Type a place or stop in Delhi instead.": "आप दिल्ली से बाहर हैं। इसके बजाय दिल्ली की कोई जगह या स्टॉप लिखें।",
    "Use my current location": "मेरी मौजूदा जगह से", "We'll pick the stop near you that gives the best trip": "हम आपके पास का वह स्टॉप चुनेंगे जिससे यात्रा सबसे अच्छी हो",
    "Bus stops": "बस स्टॉप", "Places": "जगहें", "Places © OpenStreetMap contributors": "जगहें © OpenStreetMap योगदानकर्ता",
    "Stop, place or your location": "स्टॉप, जगह या आपकी लोकेशन", "Stop or place": "स्टॉप या जगह", "Place": "जगह",
    "Your location": "आपकी जगह", "Finding you…": "आपको ढूँढ रहे हैं…", "Location blocked": "लोकेशन बंद है",
    "Starting from the stop you chose": "आपके चुने स्टॉप से शुरू",
    "You can also tap any stop on the map and choose \"Start here\".": "नक्शे पर किसी भी स्टॉप पर टैप करके \"यहाँ से शुरू\" भी चुन सकते हैं।",
    "Location is blocked for this site. Type a place or stop instead.": "इस साइट के लिए लोकेशन बंद है। कोई जगह या स्टॉप लिखें।",
    "Couldn't find your location. Type a place or stop instead.": "आपकी लोकेशन नहीं मिली। कोई जगह या स्टॉप लिखें।",
    "This browser can't share its location. Type a place or stop instead.": "यह ब्राउज़र लोकेशन नहीं दे सकता। कोई जगह या स्टॉप लिखें।",
    "No stop or place by that name. Try part of it, such as \"Saket\".": "इस नाम का कोई स्टॉप या जगह नहीं मिली। नाम का कुछ हिस्सा लिखें, जैसे \"Saket\"।",
    "Choose a different place from where you start.": "शुरू की जगह से अलग जगह चुनें।",
    "Choose where you are starting from.": "चुनें कि आप कहाँ से शुरू कर रहे हैं।", "Choose where you are going.": "चुनें कि आप कहाँ जा रहे हैं।",
    "ride time from Transport Stack ETA": "सफ़र का समय Transport Stack ETA से",
    "ride times from Transport Stack ETA, one part from bus GPS": "सफ़र का समय Transport Stack ETA से, एक हिस्सा बस GPS से",
    "Transport Stack ETA didn't answer; ride time from bus GPS": "Transport Stack ETA से जवाब नहीं मिला; सफ़र का समय बस GPS से",
    "Ride times from the Transport Stack ETA Calculator.": "सफ़र का समय Transport Stack ETA Calculator से।",
    "Every bus ride in a trip is timed by the Transport Stack ETA Calculator, asked for that route between the two stops at that time of day. When it doesn't answer in time, or only knows another route, that ride is timed from real bus trips instead, and the card says so.": "यात्रा की हर बस का समय Transport Stack ETA Calculator से है, उसी रूट पर उन दो स्टॉप के बीच, उसी समय के लिए। अगर वह समय पर जवाब न दे, या सिर्फ़ कोई दूसरा रूट जानता हो, तो उस सफ़र का समय असली बस यात्राओं से लिया जाता है, और कार्ड पर यह लिखा होता है।",
    "Backup ride times from real bus trips.": "बैकअप: सफ़र का समय असली बस यात्राओं से।",
    "Ride times come from the Transport Stack ETA Calculator for each bus. If it doesn't answer for a bus in time, that ride is timed from how long buses really took on each stretch, from bus GPS in October 2026. When the live feed shows the next bus, the wait is that bus's real arrival; otherwise it's the average wait from the DTC timetable. Stops a short walk apart count as one place, with the walk added. Crowding comes from October 2026 e-tickets. Fares are what October e-tickets cost for the same ride: the DTC fare less the 10% e-ticket discount. Metro times and waits come from the DMRC timetable, with 3 minutes to get in to the platform and 2 to get out; metro crowding from DMRC's hourly entries and exits at every station, Sep 2024 to Feb 2025; metro fares are DMRC's fares by distance.": "हर बस के सफ़र का समय Transport Stack ETA Calculator से है। अगर वह किसी बस के लिए समय पर जवाब न दे, तो उस सफ़र का समय अक्टूबर 2026 के बस GPS से है। जब लाइव फ़ीड अगली बस दिखाती है, तो इंतज़ार उसी बस के असली आने का समय है; नहीं तो DTC समय-सारणी से औसत इंतज़ार। पैदल दूरी पर बने स्टॉप एक ही जगह माने जाते हैं, और पैदल समय जोड़ा जाता है। बस की भीड़ अक्टूबर 2026 के ई-टिकटों से है। बस किराया अक्टूबर के ई-टिकट जितना: DTC किराया, 10% छूट के बाद। मेट्रो का समय और इंतज़ार DMRC समय-सारणी से, प्लेटफ़ॉर्म तक जाने के 3 मिनट और बाहर आने के 2 मिनट जोड़कर; मेट्रो की भीड़ हर स्टेशन पर हर घंटे आने-जाने वालों से (सितंबर 2024 से फ़रवरी 2025); मेट्रो किराया DMRC की दूरी वाली दरों से।",
    "Why trips still use the ETA Calculator: it is Transport Stack's own service, kept current for every route and every time of day, while our GPS times come from four days in October and age as traffic and timetables change. Our GPS times stay as the backup.": "फिर भी यात्राएँ ETA Calculator का समय क्यों दिखाती हैं: यह Transport Stack की अपनी सेवा है, जो हर रूट और दिन के हर समय के लिए अपडेट रहती है, जबकि हमारा GPS समय अक्टूबर के चार दिनों का है और ट्रैफ़िक व समय-सारणी बदलने के साथ पुराना होता जाता है। हमारा GPS समय बैकअप के रूप में रहता है।",
    "Along the line at": "लाइन के साथ, समय", "Planners": "योजनाकार", "For planners": "योजनाकारों के लिए",
    "Metro feeder bus plan": "मेट्रो फ़ीडर बस योजना", "The routes": "रूट", "What each extra bus buys": "हर अतिरिक्त बस से क्या मिलता है",
    "How the rules are met": "नियम कैसे पूरे होते हैं", "Reach": "पहुँच", "Every route, checked": "हर रूट, जाँचा हुआ",
    "Stations considered": "जिन स्टेशनों पर विचार हुआ", "Download the plan as GTFS": "योजना GTFS में डाउनलोड करें",
    "Plan as JSON (API)": "योजना JSON (API) में", "Method and assumptions": "तरीका और मान्यताएँ", "routes meet every rule": "रूट हर नियम पूरा करते हैं",
    "electric buses, 9 m": "इलेक्ट्रिक बसें, 9 मीटर", "See the feeder bus plan": "फ़ीडर बस योजना देखें", "Planning buses?": "बसें प्लान कर रहे हैं?", "Metro crowding": "मेट्रो की भीड़", "DMRC data, Sep 2024 to Feb 2025": "DMRC डेटा, सितंबर 2024 से फ़रवरी 2025",
    "Metro stations and lines, from the DMRC timetable": "मेट्रो स्टेशन और लाइनें, DMRC समय-सारणी से", "Gate codes matched to stations": "स्टेशनों से मिलाए गए गेट कोड",
    "Station entries counted, six months": "छह महीनों में गिने गए प्रवेश", "Riders on an average weekday": "औसत कार्यदिवस पर यात्री",
    "Where April 2023's trips start, against 2024-25 station entries": "अप्रैल 2023 की यात्राएँ कहाँ से शुरू हुईं, 2024-25 के प्रवेश की तुलना में",
    "Hourly exits predicted without using them, against the gate counts": "बिना इस्तेमाल किए अनुमानित हर घंटे के निकास, गेट गिनती की तुलना में",
    "Hourly exits with the fitted model": "मिलाए गए मॉडल से हर घंटे के निकास", "Average metro trip": "औसत मेट्रो यात्रा",
    "Metro crowding from station gates.": "मेट्रो की भीड़ स्टेशन गेटों से।", "Metro lines": "मेट्रो लाइनें", "How full each line is now": "हर लाइन में अभी कितनी भीड़", "Bus and metro, with crowding": "बस और मेट्रो, भीड़ के साथ",
    "Any bus number": "कोई भी बस नंबर", "Stops and stations": "स्टॉप और स्टेशन", "Every bus or train there": "वहाँ की हर बस या ट्रेन",
    "Bus": "बस", "Metro": "मेट्रो", "Metro station": "मेट्रो स्टेशन", "Trains from here": "यहाँ से ट्रेनें", "Bus stops nearby": "पास के बस स्टॉप",
    "Most people enter": "सबसे ज़्यादा लोग आते हैं", "Most people leave": "सबसे ज़्यादा लोग निकलते हैं", "Train length": "ट्रेन की लंबाई",
    "Show whole line": "पूरी लाइन दिखाएँ", "Back to this station": "इस स्टेशन पर लौटें", "See trains at this station": "इस स्टेशन की ट्रेनें देखें",
    "Timetable only": "सिर्फ़ समय-सारणी", "no crowding data": "भीड़ का डेटा नहीं", "not running": "नहीं चल रही", "timetable only": "सिर्फ़ समय-सारणी",
    "Distance": "दूरी", "Fare per person": "प्रति व्यक्ति किराया", "Buses free for women with a Pink pass": "पिंक पास वाली महिलाओं के लिए बसें मुफ़्त",
    "metro times from the DMRC timetable": "मेट्रो का समय DMRC समय-सारणी से", "crowding not known": "भीड़ पता नहीं", "from the DMRC timetable": "DMRC समय-सारणी से",
    "Matching stops and stations": "मिलते-जुलते स्टॉप और स्टेशन", "Busiest stops and stations": "सबसे व्यस्त स्टॉप और स्टेशन",
    "Find a bus stop or a metro station to see what calls there and how full it is.": "बस स्टॉप या मेट्रो स्टेशन खोजें और देखें कि वहाँ क्या रुकता है और कितनी भीड़ है।",
    "Compare buses and the metro by travel time and how crowded they'll be.": "समय और भीड़ के हिसाब से बस और मेट्रो की तुलना करें।",
    "The busiest stretch of the line in each half hour; the outlined one is the time shown.": "हर आधे घंटे में लाइन का सबसे व्यस्त हिस्सा; घेरे वाली पट्टी दिखाया गया समय है।",
    "The line is coloured by how full trains usually are on each stretch. Hover or tap a stretch or a station for details.": "लाइन का रंग बताता है कि हर हिस्से पर ट्रेनें आमतौर पर कितनी भरी होती हैं। जानकारी के लिए किसी हिस्से या स्टेशन पर टैप करें।",
    "This line isn't in DMRC's station entry and exit data, so we can show its stations and trains but not how full they are.": "यह लाइन DMRC के स्टेशन आने-जाने वाले डेटा में नहीं है, इसलिए हम इसके स्टेशन और ट्रेनें दिखा सकते हैं, भीड़ नहीं।",
    "Crowding comes from DMRC's hourly station entries and exits (Sep 2024 to Feb 2025) and where riders travel between stations. The Airport Express and the Aqua Line in Noida are run separately and aren't in that data, so they show their timetable only.": "भीड़ DMRC के हर घंटे के स्टेशन आने-जाने के आँकड़ों (सितंबर 2024 से फ़रवरी 2025) और स्टेशनों के बीच यात्रियों की आवाजाही से है। एयरपोर्ट एक्सप्रेस और नोएडा की एक्वा लाइन अलग से चलती हैं और इस डेटा में नहीं हैं, इसलिए उनकी सिर्फ़ समय-सारणी दिखती है।",
    "No stop or station by that name. Try part of it, such as \"Saket\".": "इस नाम का कोई स्टॉप या स्टेशन नहीं मिला। नाम का कुछ हिस्सा लिखें, जैसे \"Saket\"।",
    "For example, Dhaula Kuan or Rajiv Chowk": "जैसे Dhaula Kuan या Rajiv Chowk",
    "Day": "दिन", "Weekday": "कार्यदिवस", "Saturday": "शनिवार", "Sunday or holiday": "रविवार या छुट्टी", "Leaving at": "निकलने का समय",
    "Cancel": "रद्द करें", "Use this time": "यह समय चुनें", "Go back to live time": "लाइव समय पर लौटें", "Departure time": "निकलने का समय",
    "Back to live time": "लाइव समय पर लौटें",
    // feeder preview and planner
    "Preview": "प्रीव्यू", "preview": "प्रीव्यू", "Exit": "बाहर निकलें", "How it would work once the 500 feeder buses run. Not running yet.": "500 फ़ीडर बसें चलने पर ऐप ऐसे काम करेगा। ये बसें अभी नहीं चल रहीं।",
    "Plan a metro trip from here": "यहाँ से मेट्रो यात्रा प्लान करें", "About this feeder": "इस फ़ीडर के बारे में", "Planned feeder": "योजना वाली फ़ीडर",
    "new route, no crowd data yet": "नया रूट, भीड़ का डेटा अभी नहीं", "from the planned feeder timetable": "फ़ीडर की योजना वाली समय-सारणी से",
    "feeder ride from the plan's timetable, metro from the DMRC timetable": "फ़ीडर का सफ़र योजना की समय-सारणी से, मेट्रो DMRC समय-सारणी से", "Not known yet (new route)": "अभी पता नहीं (नया रूट)",
    "What riders would see": "यात्रियों को क्या दिखेगा", "See it in the app": "ऐप में देखें", "By station": "स्टेशन के हिसाब से", "tap one to see only its feeders": "किसी एक को टैप करें, सिर्फ़ उसकी फ़ीडर दिखेंगी",
    "Open the app as someone at a feeder stop in Paschim Vihar, 4 km from the metro: the next feeder in minutes, its ride to Janak Puri West, and the metro trip it joins. On the plan's timetable: these buses don't run yet.": "ऐप को ऐसे खोलें जैसे आप पश्चिम विहार में मेट्रो से 4 किमी दूर एक फ़ीडर स्टॉप पर हों: अगली फ़ीडर कुछ मिनट में, जनकपुरी वेस्ट तक उसका सफ़र, और आगे की मेट्रो यात्रा। योजना की समय-सारणी पर: ये बसें अभी नहीं चलतीं।",
    "Tap a route on the map or in the table.": "नक्शे या तालिका में कोई रूट टैप करें।", "A bus every": "हर इतनी देर में एक बस", "Hours": "समय", "Way out, way back": "जाने और लौटने का रास्ता",
    "Round trip": "आना-जाना", "Charging": "चार्जिंग", "Newly served": "नई पहुँच",
    "Metro feeder buses": "मेट्रो फ़ीडर बसें",
    "Feeder plan": "फ़ीडर योजना", "Seat Signal app": "Seat Signal ऐप", "Seat Signal feeders": "Seat Signal फ़ीडर",
    "How trips would look once the 500 feeder buses run. Not running yet.": "500 फ़ीडर बसें चलने पर यात्राएँ ऐसी दिखेंगी। ये बसें अभी नहीं चल रहीं।",
    "An example trip is filled in": "एक उदाहरण यात्रा भरी गई है", "Take a feeder bus to the metro?": "मेट्रो तक फ़ीडर बस लें?", "Due now": "अभी आने वाली है",
    "Take the feeder": "फ़ीडर लें", "Near me": "मेरे पास", "Feeder buses near me": "मेरे पास फ़ीडर बसें", "Get to the metro faster": "मेट्रो तक जल्दी पहुँचें", "See the plan": "योजना देखें", "See feeder buses near you": "अपने पास की फ़ीडर बसें देखें",
    "Too far to walk to a station? Planned feeder buses would take you there, with a bus every few minutes.": "स्टेशन पैदल जाने के लिए बहुत दूर है? योजना वाली फ़ीडर बसें आपको वहाँ ले जाएँगी, हर कुछ मिनट में एक बस।", "Show a weekday morning": "किसी कामकाजी दिन की सुबह देखें", "Feeder buses near you": "आपके पास फ़ीडर बसें",
    "Where each feeder bus is right now, and the next one at your nearest stop.": "हर फ़ीडर बस अभी कहाँ है, और आपके सबसे पास के स्टॉप पर अगली बस।",
    "Positions on the plan's timetable: these buses don't run yet.": "जगहें योजना की समय-सारणी से: ये बसें अभी नहीं चलतीं।",
    "Finding where you are…": "आपकी जगह ढूँढ रहे हैं…", "Couldn't load the feeder buses": "फ़ीडर बसें लोड नहीं हो सकीं", "Check your connection and try again.": "अपना कनेक्शन देखें और फिर कोशिश करें।", "Suggestion": "सुझाव", "See this trip": "यह यात्रा देखें", "Tap Show metro to find the trip.": "यात्रा देखने के लिए \"मेट्रो दिखाएँ\" दबाएँ।", "Planned timetable: this bus doesn't run yet.": "योजना की समय-सारणी: यह बस अभी नहीं चलती।", "Planned timetable: these buses don't run yet.": "योजना की समय-सारणी: ये बसें अभी नहीं चलतीं।", "Preview: the planned 500 feeders, as riders would use them": "प्रीव्यू: योजना की 500 फ़ीडर बसें, जैसे यात्री इस्तेमाल करेंगे",
    // levels
    "Comfortable": "आरामदायक", "Seats free": "सीटें खाली", "Show fewer": "कम दिखाएँ", "No routes found": "कोई रूट नहीं मिला", "How full the busiest stretch of the line usually is. Slide to any time to see the whole line then.": "लाइन का सबसे भीड़ वाला हिस्सा आमतौर पर कितना भरा होता है। किसी भी समय पर स्लाइड करके उस समय पूरी लाइन देखें।", "How full this route usually is. Slide to any time to see the whole route then.": "यह रूट आमतौर पर कितना भरा होता है। किसी भी समय पर स्लाइड करके उस समय पूरा रूट देखें।", "Quiet": "शांत", "Fairly busy": "थोड़ी भीड़", "Time of day": "दिन का समय", "Packed": "खचाखच", "How full buses leaving this stop usually are. Slide to any time.": "इस स्टॉप से निकलने वाली बसें आमतौर पर कितनी भरी होती हैं। किसी भी समय पर स्लाइड करें।", "Walking route © OpenStreetMap contributors": "पैदल रास्ता © OpenStreetMap योगदानकर्ता", "Loading": "लोड हो रहा है", "Bus or metro, with how full each ride is": "बस या मेट्रो, हर सफ़र में कितनी भीड़ है", "Every route, stretch by stretch": "हर रूट, हिस्से-दर-हिस्से",
    "How full each line is now": "हर लाइन अभी कितनी भरी है", "Any bus route and its live buses": "कोई भी बस रूट और उसकी लाइव बसें", "The calmest time for your trip": "आपकी यात्रा का सबसे शांत समय",
    "Every bus at a stop, every train at a station": "स्टॉप की हर बस, स्टेशन की हर ट्रेन", "To the next stop: seats free": "अगले स्टॉप तक: सीटें खाली", "Few seats": "कुछ सीटें", "Standing room": "खड़े होने की जगह", "Moderate": "मध्यम", "Busy": "भीड़",
    // tour
    "Know the crowd before you board": "बस में चढ़ने से पहले भीड़ जानें",
    "Seat Signal shows how full a Delhi bus is likely to be, stretch by stretch, before you get on. It takes about 30 seconds to show you around.": "Seat Signal चढ़ने से पहले बताता है कि दिल्ली की बस हर हिस्से पर कितनी भरी होगी। परिचय में लगभग 30 सेकंड लगते हैं।",
    "Skip": "छोड़ें", "Back": "पीछे", "Next": "आगे", "Start planning": "प्लान शुरू करें",
    "Type where you are and where you're going. Every bus shows how long it takes, how long you'll wait, the fare and how full it's likely to be.": "लिखें कि आप कहाँ हैं और कहाँ जा रहे हैं। हर बस के साथ दिखेगा कि कितना समय लगेगा, कितना इंतज़ार करना होगा, किराया और कितनी भीड़ होगी।",
    "How busy buses are right now": "अभी बसों में कितनी भीड़ है",
    "Delhi's crowd index for this half hour, learned from October's e-tickets. Drag across the chart to see other times of day.": "इस आधे घंटे का दिल्ली भीड़ सूचकांक, अक्टूबर के ई-टिकटों से। दिन का कोई और समय देखने के लिए चार्ट पर उँगली खींचें।",
    "Live, or plan ahead": "लाइव, या पहले से प्लान",
    "Seat Signal follows the time in Delhi, and shows live buses from the DTC feed. Tap here to plan for another day or time.": "Seat Signal दिल्ली का समय दिखाता है और DTC फ़ीड से लाइव बसें दिखाता है। किसी और दिन या समय के लिए यहाँ टैप करें।",
    "Everything else is one tap away": "बाकी सब बस एक टैप दूर",
    "The calmest time for your trip, live buses on any route, every bus at a stop, and how we worked it all out. Tap the ? at the top to see this tour again.": "आपकी यात्रा का सबसे शांत समय, किसी भी रूट की लाइव बसें, एक स्टॉप की हर बस, और हमने यह सब कैसे निकाला। यह परिचय फिर देखने के लिए ऊपर ? दबाएँ।",
    "Plan a trip ": "यात्रा प्लान करें",
    // plan page
    "Compare buses by travel time and how crowded they'll be.": "समय और भीड़ के हिसाब से बसों की तुलना करें।",
    "Leaving": "निकलना", "Now": "अभी", "Later": "बाद में", "Time": "समय", "Sort by": "क्रम", "Balanced": "संतुलित",
    "Fastest": "सबसे तेज़", "Calmest": "सबसे कम भीड़", "Cheapest": "सबसे सस्ता", "Pick stops on the map": "नक्शे पर स्टॉप चुनें",
    "Near me": "मेरे पास", "Hover over or tap the line to see how full each stretch is.": "हर हिस्से की भीड़ देखने के लिए लाइन पर टैप करें।",
    "Zoom in to see the stops, then tap one to start or end your trip there.": "स्टॉप देखने के लिए ज़ूम करें, फिर यात्रा शुरू या ख़त्म करने के लिए किसी पर टैप करें।",
    "Choose two stops": "दो स्टॉप चुनें",
    "Pick where you're starting and where you're going. We'll show the buses, how long they take, and how full they're likely to be.": "चुनें कि आप कहाँ से शुरू कर रहे हैं और कहाँ जा रहे हैं। हम बसें, उनका समय और उनकी भीड़ दिखाएँगे।",
    "Try a trip": "कोई यात्रा आज़माएँ", "A busy morning commute": "सुबह की भीड़ वाली यात्रा", "Across south Delhi": "दक्षिणी दिल्ली के आर-पार",
    "With one change": "एक बार बस बदलकर", "Tap a stop for details. Zoom in to see other stops nearby.": "जानकारी के लिए स्टॉप पर टैप करें। आसपास के स्टॉप देखने के लिए ज़ूम करें।",
    "A calmer time to leave": "निकलने का शांत समय", "Best overall": "सबसे अच्छा", "Least crowded": "सबसे कम भीड़",
    "How often it comes": "कितनी बार आती है", "Time on the bus": "बस में समय", "Transport Stack ETA": "Transport Stack ETA",
    "checking…": "जाँच हो रही है…", "Fare per person, e-ticket": "प्रति व्यक्ति किराया, ई-टिकट",
    "Free for women with a Pink pass": "पिंक पास वाली महिलाओं के लिए मुफ़्त", "Distance by bus": "बस से दूरी", "Crowding": "भीड़",
    "Chance of a seat when you board": "चढ़ते समय सीट मिलने की संभावना", "Hide stops": "स्टॉप छिपाएँ", "Show stops": "स्टॉप दिखाएँ",
    "Show on map": "नक्शे पर दिखाएँ", "Show whole trip": "पूरी यात्रा दिखाएँ", "Show whole route": "पूरा रूट दिखाएँ",
    "Crowding map": "भीड़ का नक्शा", "Stations on the line": "लाइन के स्टेशन", "Bus stops on the route": "रूट के बस स्टॉप",
    "Each stop is coloured by how full the bus or train is to the next one at the time shown.": "हर स्टॉप का रंग बताता है कि दिखाए गए समय पर अगले स्टॉप तक बस या ट्रेन कितनी भरी है।", "Metro line": "मेट्रो लाइन", "to": "से", "· seats likely": "· सीट मिलने की संभावना", "· a seat is possible": "· सीट मिल सकती है",
    "· you may stand": "· खड़े होना पड़ सकता है", "· expect to stand": "· खड़े होकर जाना होगा", "Direction": "दिशा", "Crowding at": "भीड़, समय", "No route found.": "कोई रूट नहीं मिला।",
    "Not running at this time.": "इस समय नहीं चलती।", "See crowding stretch by stretch on a map": "नक्शे पर हर हिस्से की भीड़ देखें",
    "How full each stretch of a bus route or metro line usually is. Drag the slider to change the time of day.": "बस रूट या मेट्रो लाइन का हर हिस्सा आमतौर पर कितना भरा होता है। समय बदलने के लिए स्लाइडर खींचें।",
    "Load comes from DMRC's hourly station entries and exits (Sep 2024 to Feb 2025). Each trip is placed on its quickest path, and the riders on a stretch are divided by the trains that hour.": "भीड़ DMRC के स्टेशनों पर हर घंटे आने-जाने वालों की गिनती (सितंबर 2024 से फ़रवरी 2025) से निकाली गई है। हर यात्रा को सबसे तेज़ रास्ते पर रखा गया है, और किसी हिस्से के यात्रियों को उस घंटे की ट्रेनों से भाग दिया गया है।",
    "Load comes from October 2026 e-tickets. Each ticket counts on every stretch from the stop where the rider got on to the stop where they got off, in the half hour the bus passes it. E-tickets are a sample of riders, so the numbers show where and when buses fill up, not exact passenger counts.": "भीड़ अक्टूबर 2026 के ई-टिकटों से निकाली गई है। हर टिकट, यात्री के चढ़ने वाले स्टॉप से उतरने वाले स्टॉप तक हर हिस्से पर गिना जाता है, उस आधे घंटे में जब बस वहाँ से गुज़रती है। ई-टिकट यात्रियों का एक हिस्सा भर हैं, इसलिए ये संख्याएँ बताती हैं कि बसें कहाँ और कब भरती हैं, यात्रियों की सटीक गिनती नहीं।",
    "listed here, but buses stop there later in the trip": "सूची में यहाँ है, पर बसें वहाँ यात्रा में बाद में रुकती हैं",
    "Crowding at other times": "दूसरे समय पर भीड़", "For the best overall trip, if you leave earlier or later.": "सबसे अच्छी यात्रा के लिए, अगर आप पहले या बाद में निकलें।",
    "Tap a time to see how crowded it is.": "भीड़ देखने के लिए कोई समय टैप करें।", "See the whole day": "पूरा दिन देखें",
    "How these times are worked out": "ये समय कैसे निकाले गए",
    "Each ride is timed stop by stop from how long buses really took on that stretch at that hour, from bus GPS on 14, 15, 16 and 18 October 2026. When the live feed shows the next bus, the wait is that bus's real arrival; otherwise it's the average wait from the DTC timetable. Stops a short walk apart count as one place, with the walk added. Crowding comes from October 2026 e-tickets. Fares are what October e-tickets cost for the same ride: the DTC fare less the 10% e-ticket discount.": "हर सफ़र का समय स्टॉप-दर-स्टॉप इस पर आधारित है कि उस समय उस हिस्से पर बसों को असल में कितना समय लगा (14, 15, 16 और 18 अक्टूबर 2026 का बस GPS)। जब लाइव फ़ीड अगली बस दिखाती है, तो इंतज़ार उसी बस के असली आने का समय है; नहीं तो DTC समय-सारणी से औसत इंतज़ार। पैदल दूरी पर बने स्टॉप एक ही जगह माने जाते हैं, और पैदल समय जोड़ा जाता है। भीड़ अक्टूबर 2026 के ई-टिकटों से है। किराया वही है जो अक्टूबर में ई-टिकट पर लगा: DTC किराया, 10% ई-टिकट छूट के बाद।",
    "Limited data": "कम डेटा", "Time estimated": "अनुमानित समय", "No bus seen coming yet": "अभी कोई बस आती नहीं दिख रही",
    "Few buses at this time": "इस समय कम बसें", "Timetable not known": "समय-सारणी उपलब्ध नहीं",
    "it plans the other part on a different route": "बाकी हिस्सा यह दूसरे रूट से बताता है",
    "Few tickets on these routes": "इन रूटों पर कम टिकट",
    "Every bus between these stops has thin or unclear ticket data for October, so these times and crowding levels are rough.": "इन स्टॉप के बीच हर बस का अक्टूबर का टिकट डेटा कम या अस्पष्ट है, इसलिए ये समय और भीड़ मोटा अनुमान हैं।",
    "Walk instead": "पैदल जाएँ", "No buses found": "कोई बस नहीं मिली",
    "Show metro trips": "मेट्रो यात्राएँ दिखाएँ", "Show metro": "मेट्रो दिखाएँ", "Finding metro": "मेट्रो खोज रहे हैं", "Finding buses": "बसें खोज रहे हैं",
    "No trip": "कोई यात्रा नहीं", "Map layers": "नक्शे की परतें", "Live traffic": "अभी का ट्रैफ़िक", "Last trains": "आख़िरी ट्रेनें", "Late evening": "देर शाम", "The last trains may have gone.": "हो सकता है आख़िरी ट्रेनें जा चुकी हों।",
    "Not long before the last trains.": "आख़िरी ट्रेनों से कुछ ही पहले।", "DMRC's last-train times": "DMRC की आख़िरी ट्रेनों का समय", "before you set off, or take the bus.": "निकलने से पहले, या बस लें।", "before you set off.": "निकलने से पहले।", "Map": "नक्शा", "Satellite": "सैटेलाइट", "Places by Google": "जगहें Google से", "Dropped pin": "लगाया गया पिन", "Finding the address…": "पता ढूँढ रहे हैं…",
    "Point on the map": "नक्शे पर चुनी जगह", "No address found here": "यहाँ का पता नहीं मिला", "Tap a stop, a station or any spot": "कोई स्टॉप, स्टेशन या जगह छुएँ",
    "Couldn't find that place. Try another or pick a stop.": "वह जगह नहीं मिली। कोई और जगह या स्टॉप चुनें।",
    "The line is drawn in its own colour. The list says where trains get fuller, and hovering or tapping a stretch or a station says how full.": "लाइन अपने रंग में दिखाई गई है। सूची बताती है कि ट्रेनें कहाँ भरने लगती हैं; किसी हिस्से या स्टेशन पर रुकें या छुएँ तो भीड़ दिखेगी।", "Every bus here": "यहाँ की हर बस", "Station details": "स्टेशन की जानकारी", "Take me to the stop": "मुझे स्टॉप तक ले चलें", "Take me to the station": "मुझे स्टेशन तक ले चलें", "Take me there": "मुझे वहाँ ले चलें", "Zoom in": "ज़ूम इन", "Zoom out": "ज़ूम आउट", "Traffic": "ट्रैफ़िक", "Show live traffic from Google": "Google से अभी का ट्रैफ़िक देखें", "Traffic isn't available right now": "ट्रैफ़िक अभी उपलब्ध नहीं है", "Metro stations": "मेट्रो स्टेशन", "We'll find the stations near you": "हम आपके पास के स्टेशन ढूँढेंगे",
    "Bus stop, place or your location": "बस स्टॉप, जगह या आपकी लोकेशन", "Bus stop or place": "बस स्टॉप या जगह",
    "Metro station, place or your location": "मेट्रो स्टेशन, जगह या आपकी लोकेशन", "Metro station or place": "मेट्रो स्टेशन या जगह",
    'No station or place by that name. Try part of it, such as "Rajiv".': 'इस नाम का कोई स्टेशन या जगह नहीं मिली। नाम का कुछ हिस्सा लिखें, जैसे "Rajiv"।',
    "Travelling by": "किससे जा रहे हैं", "on the bus": "बस में", "on the train": "ट्रेन में", "riding": "सफ़र में", "Arrives first": "सबसे पहले पहुँचाए", "Soonest": "सबसे पहले",
    "Times are on the bus or train; waiting and walking are on each trip.": "समय सिर्फ़ बस या ट्रेन में बीता समय है; इंतज़ार और पैदल का समय हर यात्रा पर लिखा है।", "Bus and metro take about the same time and cost.": "बस और मेट्रो में लगभग बराबर समय और किराया लगता है।", "Finding metro trips": "मेट्रो यात्राएँ खोज रहे हैं", "No metro trip found": "कोई मेट्रो यात्रा नहीं मिली",
    "No metro station is close enough to both ends of this trip, even with a bus to the station.": "इस यात्रा के दोनों सिरों के पास कोई मेट्रो स्टेशन नहीं है, स्टेशन तक बस लेकर भी नहीं।",
    "Compare buses by travel time and how crowded they'll be. Switch to the metro any time.": "समय और भीड़ के हिसाब से बसों की तुलना करें। जब चाहें मेट्रो पर जाएँ।",
    "We couldn't find a direct bus or a trip with one change between these stops in the October ticket data.": "अक्टूबर के टिकट डेटा में इन स्टॉप के बीच कोई सीधी बस या एक बार बदलकर जाने वाली यात्रा नहीं मिली।",
    "Map for choosing stops and seeing your trip": "स्टॉप चुनने और यात्रा देखने का नक्शा", "Zoom in": "ज़ूम इन", "Zoom out": "ज़ूम आउट",
    // best time
    "See how crowded your trip is at every time of day, and when it's calmest.": "देखें कि दिन के हर समय आपकी यात्रा में कितनी भीड़ है, और कब सबसे कम।",
    "Show the whole day": "पूरा दिन दिखाएँ", "We'll check your trip every half hour from 5:30 am to 11 pm and show when it's calmest.": "हम सुबह 5:30 से रात 11 बजे तक हर आधे घंटे पर आपकी यात्रा देखेंगे और बताएँगे कि कब सबसे कम भीड़ है।",
    "Trip": "यात्रा", "Calmest time": "सबसे शांत समय", "Most crowded": "सबसे ज़्यादा भीड़", "Through the day": "दिन भर",
    "Hover over or tap a bar to see that departure.": "उस समय की यात्रा देखने के लिए किसी पट्टी पर टैप करें।",
    "Trip time, including waiting": "यात्रा का समय, इंतज़ार सहित", "Buses": "बसें", "Chance of a seat": "सीट की संभावना",
    "Plan this trip now": "यह यात्रा अभी प्लान करें", "Leaving at ": "निकलने का समय",
    // routes, stops
    "Type the number on the front of the bus.": "बस के आगे लिखा नंबर टाइप करें।", "Route number": "रूट नंबर",
    "For example, 717A, 8 or 534": "जैसे 717A, 8 या 534", "AC": "AC", "Busiest time": "सबसे ज़्यादा भीड़ का समय",
    "Typical e-ticket fare": "आम ई-टिकट किराया", "Tickets that agree with the stop order": "स्टॉप के क्रम से मेल खाते टिकट",
    "Each bar is half an hour; the outlined one is the time shown.": "हर पट्टी आधा घंटा है; घेरे वाली पट्टी दिखाया गया समय है।",
    "Tap a half hour to read it.": "पढ़ने के लिए कोई आधा घंटा टैप करें।",
    "The line is coloured by how full the bus usually is on each stretch. Hover or tap a stretch or a stop for details, or slide \"Through the day\" to see the route at another time.": "लाइन का रंग बताता है कि हर हिस्से पर बस आमतौर पर कितनी भरी होती है। जानकारी के लिए किसी हिस्से या स्टॉप पर टैप करें, या किसी और समय का रूट देखने के लिए \"दिन भर\" को स्लाइड करें।",
    "Find a stop to see every bus that calls there and how full they are.": "स्टॉप खोजें और वहाँ रुकने वाली हर बस और उसकी भीड़ देखें।",
    "Stop name": "स्टॉप का नाम", "Busiest stops": "सबसे व्यस्त स्टॉप", "Stop": "स्टॉप", "Plan a trip from here": "यहाँ से यात्रा प्लान करें",
    "Plan a trip to here": "यहाँ तक यात्रा प्लान करें", "Plan from here": "यहाँ से प्लान करें", "Plan to here": "यहाँ तक प्लान करें",
    "Start here": "यहाँ से शुरू", "Go here": "यहाँ जाएँ", "Choose on map": "नक्शे पर चुनें", "Move the map to the spot, or tap a stop": "नक्शे को उस जगह पर ले जाएँ, या किसी स्टॉप पर टैप करें",
    "Choose on the map": "नक्शे पर चुनें", "Close the map": "नक्शा बंद करें", "Choose start": "शुरुआत चुनें", "Choose destination": "मंज़िल चुनें",
    "Speak": "बोलें", "Resize the panel": "पैनल का आकार बदलें", "Plan a trip and explore": "यात्रा प्लान करें और देखें", "Map around you": "आपके आसपास का नक्शा",
    "Remove from saved trips": "सेव की गई यात्राओं से हटाएँ", "Save this trip": "यह यात्रा सेव करें", "Zoom in to choose a place": "जगह चुनने के लिए ज़ूम करें",
    "Trying to find where you are…": "आपकी लोकेशन ढूँढ रहे हैं…", "Move the map to choose where you are": "आप कहाँ हैं, यह चुनने के लिए नक्शा खिसकाएँ", "Bus stop": "बस स्टॉप",
    "The map follows you": "नक्शा आपके साथ चलता है",
    "Tap here, or say where you're going. Your trip starts from the blue dot on the map. Every bus shows how long it takes, how long you'll wait, the fare and how full it's likely to be.": "यहाँ टैप करें, या बोलकर बताएँ कि आप कहाँ जा रहे हैं। आपकी यात्रा नक्शे के नीले बिंदु से शुरू होती है। हर बस के साथ दिखता है कि कितना समय लगेगा, कितना इंतज़ार करना होगा, किराया कितना है और उसमें कितनी भीड़ होने की संभावना है।",
    "Move the map under the blue dot. Hold it still for a moment and the nearest bus stops and metro stations float up. Tap one to start there.": "नीले बिंदु के नीचे नक्शा खिसकाएँ। एक पल रुकें, तो सबसे पास के बस स्टॉप और मेट्रो स्टेशन ऊपर आ जाएँगे। वहाँ से शुरू करने के लिए किसी एक को टैप करें।",
    "Where you start": "आप कहाँ से शुरू करेंगे", "Where you're going": "आप कहाँ जा रहे हैं", "Show where I am": "मैं कहाँ हूँ, दिखाएँ",
    "Choose where you start on the map": "शुरुआत की जगह नक्शे पर चुनें", "Choose where you go on the map": "मंज़िल नक्शे पर चुनें", "See every bus at this stop": "इस स्टॉप की हर बस देखें", "Back to this stop": "इस स्टॉप पर लौटें",
    "Buses usually calmest here": "यहाँ बसें आमतौर पर सबसे खाली", "Buses usually busiest here": "यहाँ बसें आमतौर पर सबसे भरी",
    "How full buses leaving this stop usually are.": "इस स्टॉप से निकलने वाली बसें आमतौर पर कितनी भरी होती हैं।",
    "Where it is": "कहाँ है", "Open in full map": "बड़े नक्शे में खोलें", "Tap a nearby stop to see its buses or plan a trip from it.": "आसपास के किसी स्टॉप की बसें देखने या वहाँ से यात्रा प्लान करने के लिए उस पर टैप करें।",
    "Buses at this stop": "इस स्टॉप की बसें", "Ends here": "यहीं ख़त्म", "We don't know that route": "यह रूट हमें नहीं पता",
    "We don't know that stop": "यह स्टॉप हमें नहीं पता", "The link may be old, or the route number may have changed.": "लिंक पुराना हो सकता है, या रूट नंबर बदल गया हो।",
    "The link may be old, or the stop's name may have changed.": "लिंक पुराना हो सकता है, या स्टॉप का नाम बदल गया हो।",
    "Find a stop": "स्टॉप खोजें", "That didn't load": "यह लोड नहीं हुआ", "Try again": "फिर कोशिश करें",
    "You are offline. Check your connection and try again.": "आप ऑफ़लाइन हैं। कनेक्शन जाँचें और फिर कोशिश करें।",
    "Something went wrong on our side.": "हमारी तरफ़ कुछ गड़बड़ हो गई।",
    "Limited data ": "कम डेटा", "This route had fewer than 600 e-tickets in October, so its crowding is less certain.": "अक्टूबर में इस रूट पर 600 से कम ई-टिकट थे, इसलिए इसकी भीड़ का अनुमान कम पक्का है।",
    // crowd page
    "Tap or drag the line, or use the arrow keys, to see any time of day. To plan for another time, use the time button at the top.": "दिन का कोई भी समय देखने के लिए लाइन पर टैप करें, खींचें या ऐरो कुंजियाँ दबाएँ। किसी और समय के लिए ऊपर समय वाला बटन इस्तेमाल करें।",
    "Peak": "सबसे ज़्यादा", "Tap or drag to see any time": "कोई भी समय देखने के लिए टैप करें या खींचें", "Changing fastest": "सबसे तेज़ी से बदल रहे",
    "compared with half an hour earlier": "आधे घंटे पहले की तुलना में", "Blue strip under the number: AC bus": "नंबर के नीचे नीली पट्टी: AC बस",
    "No strip: non-AC bus": "पट्टी नहीं: नॉन-AC बस",
    // how we know
    "The data and checks behind every number in Seat Signal. New here?": "Seat Signal के हर आँकड़े के पीछे का डेटा और जाँच। पहली बार आए हैं?",
    "Rush hours": "भीड़ के घंटे", "Morning, 8 to 11 am, compared with midday": "सुबह 8 से 11 बजे, दोपहर की तुलना में",
    "Evening, 5 to 9 pm, compared with midday": "शाम 5 से 9 बजे, दोपहर की तुलना में", "Busiest half hour on a weekday": "कार्यदिवस का सबसे व्यस्त आधा घंटा",
    "Boardings per half hour · drag to explore": "हर आधे घंटे में चढ़ने वाले · देखने के लिए खींचें", "Days of the week": "हफ़्ते के दिन",
    "Average weekday": "औसत कार्यदिवस", "Average Saturday": "औसत शनिवार", "Average Sunday or holiday": "औसत रविवार या छुट्टी",
    "Holidays found from the data alone": "सिर्फ़ डेटा से पहचानी गई छुट्टियाँ", "Stop order": "स्टॉप का क्रम",
    "Routes lined up with the Delhi bus timetable (GTFS)": "दिल्ली बस समय-सारणी (GTFS) से मिलाए गए रूट",
    "Tickets between timetable stops that ride forwards": "समय-सारणी के स्टॉप के बीच आगे की ओर चलने वाले टिकट",
    "All tickets that ride forwards": "आगे की ओर चलने वाले सभी टिकट", "Travel times": "यात्रा के समय",
    "Tickets on routes with a measured length": "मापी गई लंबाई वाले रूटों पर टिकट", "Average bus speed, weekday 6 pm": "औसत बस रफ़्तार, कार्यदिवस शाम 6 बजे",
    "Average bus speed, weekday 3 am": "औसत बस रफ़्तार, कार्यदिवस सुबह 3 बजे", "Tickets on routes with timetable waiting times": "समय-सारणी वाले इंतज़ार समय के रूटों पर टिकट",
    "Scheduled departures used for waiting times": "इंतज़ार के लिए इस्तेमाल हुई निर्धारित रवानगियाँ",
    "E-tickets whose price our fare table matches exactly": "ई-टिकट जिनकी कीमत हमारी किराया तालिका से ठीक मेल खाती है",
    "Fare table, typical error per ticket": "किराया तालिका, प्रति टिकट आम ग़लती", "Tickets on routes timed from real bus trips": "असली बस यात्राओं से समय वाले रूटों पर टिकट",
    "Rides within 5 minutes of what the bus really took": "सफ़र जिनका अनुमान असली समय से 5 मिनट के भीतर रहा",
    "The earlier speed-map method, same rides: typical error, within 5 minutes": "पुराना रफ़्तार-नक्शा तरीका, वही सफ़र: आम ग़लती, 5 मिनट के भीतर",
    "Stops the timetable lists out of place, found from bus GPS": "समय-सारणी में ग़लत जगह दर्ज स्टॉप, बस GPS से पहचाने गए",
    "Seat Signal on those rides: typical error, within 5 minutes, closer of the two": "उन्हीं सफ़रों पर Seat Signal: आम ग़लती, 5 मिनट के भीतर, दोनों में ज़्यादा सही",
    "Speeds on 16 Oct predicted from earlier days, typical error": "16 अक्टूबर की रफ़्तार, पिछले दिनों से अनुमान, आम ग़लती",
    "Bus speed through the day": "दिन भर बस की रफ़्तार", "Average weekday speed, km/h · drag to explore": "कार्यदिवस की औसत रफ़्तार, km/h · देखने के लिए खींचें",
    "Week to week": "हफ़्ता-दर-हफ़्ता", "Riders by route and half hour, how closely one week matches another": "रूट और आधे घंटे के हिसाब से यात्री, एक हफ़्ता दूसरे से कितना मिलता है",
    "Typical change in one route's half hour from one week to the next": "एक हफ़्ते से अगले हफ़्ते एक रूट के आधे घंटे में आम बदलाव",
    "Busiest weekday half hour, each week": "हर हफ़्ते कार्यदिवस का सबसे व्यस्त आधा घंटा", "Morning rush compared with midday, each week": "हर हफ़्ते सुबह की भीड़, दोपहर की तुलना में",
    "Of the 20 busiest routes, how many stay in the top 20 the next week": "20 सबसे व्यस्त रूटों में से कितने अगले हफ़्ते भी टॉप 20 में रहते हैं",
    "How it works": "यह कैसे काम करता है", "Stops in the right order.": "स्टॉप सही क्रम में।",
    "Each route is lined up with the same route in the Delhi bus timetable (GTFS), matching stop names among that route's own stops. A stop the timetable doesn't list goes where its riders' tickets say it belongs. Routes the timetable doesn't know are ordered from millions of ticket start and end pairs, because people only ride forwards.": "हर रूट को दिल्ली बस समय-सारणी (GTFS) के उसी रूट से मिलाया गया है, उसी रूट के स्टॉप के नामों से। जो स्टॉप समय-सारणी में नहीं है, वह वहाँ रखा गया है जहाँ उसके यात्रियों के टिकट बताते हैं। जो रूट समय-सारणी में नहीं हैं, उनका क्रम लाखों टिकटों के शुरू और आख़िरी स्टॉप से निकाला गया है, क्योंकि लोग आगे की ओर ही सफ़र करते हैं।",
    "Each ticket counts on every stretch it rides.": "हर टिकट उस हर हिस्से पर गिना जाता है जिस पर वह चलता है।",
    "A ticket from stop A to stop F is one person on board from A all the way to F.": "स्टॉप A से F तक का टिकट मतलब A से F तक बस में एक व्यक्ति।",
    "Weekdays, Saturdays, and Sundays or holidays are kept apart.": "कार्यदिवस, शनिवार और रविवार या छुट्टियाँ अलग रखे गए हैं।",
    "Holidays are spotted as weekdays with much lower demand.": "छुट्टियाँ उन कार्यदिवसों से पहचानी जाती हैं जिनमें माँग बहुत कम रही।",
    "A crowd index from 0 to 100.": "0 से 100 तक का भीड़ सूचकांक।",
    "It's calibrated across the whole network, so busy corridors and quiet hours both read clearly.": "इसे पूरे नेटवर्क पर मिलाया गया है, ताकि व्यस्त रास्ते और शांत घंटे दोनों साफ़ दिखें।",
    "Ride times from real bus trips.": "सफ़र का समय असली बस यात्राओं से।",
    "Every GPS-tracked bus trip on 14, 15, 16 and 18 October was followed along its route: when it reached and left each stop. Each stretch between two stops is timed by how long buses really took there at that hour, stops at signals and bus stops included. A stretch no bus was seen on falls back to the route's length and the area's measured bus speed.": "14, 15, 16 और 18 अक्टूबर की हर GPS वाली बस यात्रा को उसके रूट पर देखा गया: वह हर स्टॉप पर कब पहुँची और कब निकली। दो स्टॉप के बीच हर हिस्से का समय वही है जो उस समय बसों को असल में लगा, सिग्नल और स्टॉप पर रुकना शामिल। जिस हिस्से पर कोई बस नहीं दिखी, वहाँ रूट की लंबाई और इलाके की मापी गई रफ़्तार इस्तेमाल होती है।",
    "A second opinion on every trip.": "हर यात्रा पर दूसरी राय।",
    "Each trip card also asks the Transport Stack ETA Calculator for the same ride and shows its time next to ours. On real October rides it ran about a fifth faster than the buses did, so we keep our own times as the main answer and show its figure for comparison.": "हर यात्रा कार्ड उसी सफ़र के लिए Transport Stack ETA Calculator से भी पूछता है और उसका समय हमारे समय के साथ दिखाता है। अक्टूबर के असली सफ़रों पर उसका समय बसों से लगभग पाँचवाँ हिस्सा कम निकला, इसलिए मुख्य जवाब हमारा समय है और उसका आँकड़ा तुलना के लिए।",
    "Nearby stops count as one place.": "पास-पास के स्टॉप एक जगह माने जाते हैं।",
    "The same spot often has several names in the data (\"Tilangpur Kotla\" and \"Tilang Pur Kotla\"), and the stop across the road is another. Trips can start, end or change buses at any stop within a short walk, with the walk added to the time.": "डेटा में एक ही जगह के अक्सर कई नाम होते हैं (\"Tilangpur Kotla\" और \"Tilang Pur Kotla\"), और सड़क पार का स्टॉप एक और नाम। यात्रा थोड़ी पैदल दूरी के किसी भी स्टॉप से शुरू, ख़त्म या बदली जा सकती है, और पैदल समय जोड़ा जाता है।",
    "Waiting from the live feed, else the timetable.": "इंतज़ार लाइव फ़ीड से, नहीं तो समय-सारणी से।",
    "When the live bus feed shows the next bus coming, the wait is that bus's real arrival. Otherwise: the DTC timetable lists every scheduled departure. Shifted to each stop by its scheduled running time, it gives how often a bus comes there at that hour and the average wait for someone who turns up then. That wait is part of every trip time, and a change of bus adds a 3-minute walk plus the wait for the next bus.": "जब लाइव बस फ़ीड अगली बस आती दिखाती है, तो इंतज़ार उसी बस के असली आने का समय है। नहीं तो DTC समय-सारणी की हर निर्धारित रवानगी से, हर स्टॉप तक के निर्धारित समय के हिसाब से, निकाला जाता है कि उस घंटे वहाँ बस कितनी बार आती है और उस समय पहुँचने वाले को औसतन कितना इंतज़ार करना होगा। यह इंतज़ार हर यात्रा के समय में शामिल है, और बस बदलने पर 3 मिनट पैदल और अगली बस का इंतज़ार जुड़ता है।",
    "Fares from what riders paid.": "किराया वही जो यात्रियों ने दिया।",
    "For each route, the fare for riding a given number of stops is the price most October e-tickets paid for that ride. Fares come in fixed steps (the DTC fare less the 10% e-ticket discount), and a longer ride never costs less. A trip with a change of bus needs one ticket per bus.": "हर रूट पर किसी तय संख्या के स्टॉप का किराया वही है जो अक्टूबर में ज़्यादातर ई-टिकटों पर लगा। किराया तय पायदानों में है (DTC किराया, 10% ई-टिकट छूट के बाद), और लंबा सफ़र कभी सस्ता नहीं होता। बस बदलने वाली यात्रा में हर बस का अलग टिकट लगता है।",
    "Live by default.": "अपने-आप लाइव।",
    "The site follows the current time in Delhi and moves on every half hour. Crowding is what's typical for that time, learned from October tickets, not a live count.": "साइट दिल्ली का मौजूदा समय दिखाती है और हर आधे घंटे आगे बढ़ती है। भीड़ उस समय की आम भीड़ है, अक्टूबर के टिकटों से, लाइव गिनती नहीं।",
    "What this can't tell you yet": "यह अभी क्या नहीं बता सकता",
    "API documentation:": "API दस्तावेज़:", "Seat Signal": "Seat Signal",
  };

  // sentences with numbers, times and names: [pattern, Hindi]; names and times pass through as they are
  const R = [
    [/^Good (morning|afternoon|evening)\.$/, (m) => ({ morning: "सुप्रभात।", afternoon: "नमस्कार।", evening: "शुभ संध्या।" })[m[1]]],
    [/^Buses are quiet (right now|on .+), so you have a good chance of getting a seat\.$/, (m) => `${whenHi(m[1])} बसें खाली हैं, सीट मिलने की अच्छी संभावना है।`],
    [/^Buses are fairly busy (right now|on .+)\. You'll often get a seat, but not on every route\.$/, (m) => `${whenHi(m[1])} बसों में ठीक-ठाक भीड़ है। अक्सर सीट मिल जाती है, पर हर रूट पर नहीं।`],
    [/^Buses are busy (right now|on .+), so you may have to stand for part of the way\.$/, (m) => `${whenHi(m[1])} बसों में भीड़ है, कुछ रास्ता खड़े होकर जाना पड़ सकता है।`],
    [/^Metro trains are quiet (right now|on .+), so you have a good chance of getting a seat\.$/, (m) => `${whenHi(m[1])} मेट्रो खाली है, सीट मिलने की अच्छी संभावना है।`],
    [/^Metro trains are fairly busy (right now|on .+)\. You may find a seat, but expect to stand on busy stretches\.$/, (m) => `${whenHi(m[1])} मेट्रो में ठीक-ठाक भीड़ है। सीट मिल सकती है, पर भीड़ वाले हिस्सों में खड़े होना पड़ेगा।`],
    [/^Metro trains are busy (right now|on .+), so you'll probably stand for part of the way\.$/, (m) => `${whenHi(m[1])} मेट्रो में भीड़ है, कुछ रास्ता शायद खड़े होकर जाना पड़ेगा।`],
    [/^Metro trains are packed (right now|on .+)\. Expect to stand, or check a calmer time to travel\.$/, (m) => `${whenHi(m[1])} मेट्रो खचाखच भरी है। खड़े होकर जाना होगा, या कोई शांत समय देखें।`],
    [/^Buses are packed (right now|on .+)\. Expect to stand, or check a calmer time to travel\.$/, (m) => `${whenHi(m[1])} बसें खचाखच भरी हैं। खड़े होकर जाना होगा, या कोई शांत समय देखें।`],
    [/^Good (morning|afternoon|evening)\. (.+)$/, (m) => `${({ morning: "सुप्रभात।", afternoon: "नमस्कार।", evening: "शुभ संध्या।" })[m[1]]} ${tr1(m[2]) ?? m[2]}`],
    [/^Starting from the best stop near (.+)$/, (m) => m[1] === "you" ? "आपके पास के सबसे अच्छे स्टॉप से शुरू" : `${m[1]} के पास के सबसे अच्छे स्टॉप से शुरू`],
    [/^Or start from another stop near (.+)$/, (m) => m[1] === "you" ? "या अपने पास के किसी और स्टॉप से शुरू करें" : `या ${m[1]} के पास के किसी और स्टॉप से शुरू करें`],
    [/^([\d.]+) km away · trip (\d+) min( · best)?$/, (m) => `${m[1]} km दूर · यात्रा ${m[2]} मिनट${m[3] ? " · सबसे अच्छा" : ""}`],
    [/^(.+), ([\d.]+) km from (you|.+)\.(?: (\d+) nearer stops? (?:has|have) no bus to (.+)\.)?$/, (m) => `${m[1]}, ${m[3] === "you" ? "आपसे" : `${m[3]} से`} ${m[2]} km दूर।${m[4] ? ` ${m[4]} नज़दीकी स्टॉप से ${m[5]} की कोई बस नहीं।` : ""}`],
    [/^Walk (\d+) m, about (\d+) min$/, (m) => `${m[1]} मीटर पैदल, लगभग ${min(m[2])}`],
    [/^How full trains usually are on each line (right now|at (.+)), on its busiest stretch\.$/, (m) => `हर लाइन के सबसे व्यस्त हिस्से पर ${m[1] === "right now" ? "अभी" : `${m[2]} पर`} ट्रेनें आमतौर पर कितनी भरी होती हैं।`],
    [/^(\d+) stations?$/, (m) => `${m[1]} स्टेशन`],
    [/^a train about every ([\d.]+) min$/, (m) => `लगभग हर ${m[1]} मिनट में एक ट्रेन`],
    [/^a train every ([\d.]+) minutes$/, (m) => `हर ${m[1]} मिनट में एक ट्रेन`], [/^A train every ([\d.]+) minutes$/, (m) => `हर ${m[1]} मिनट में एक ट्रेन`],
    [/^every ([\d.]+) min$/, (m) => `हर ${m[1]} मिनट`], [/^busiest (.+) to (.+)$/, (m) => `सबसे व्यस्त ${m[1]} से ${m[2]}`],
    [/^Busiest stretch at (.+), (weekday|saturday|sunday or holiday)$/, (m) => `${m[1]} पर सबसे व्यस्त हिस्सा, ${{ weekday: "कार्यदिवस", saturday: "शनिवार", "sunday or holiday": "रविवार या छुट्टी" }[m[2]]}`],
    [/^(.+) to (.+), about ([\d,]+) on a train for ([\d,]+)$/, (m) => `${m[1]} से ${m[2]}, ${m[4]} क्षमता वाली ट्रेन में लगभग ${m[3]} लोग`],
    [/^about ([\d,]+) on a train for ([\d,]+)$/, (m) => `${m[2]} क्षमता वाली ट्रेन में लगभग ${m[1]} लोग`], [/^no trains at this hour$/, () => "इस घंटे ट्रेनें नहीं"],
    [/^(\d+) coaches, about ([\d,]+) people when full$/, (m) => `${m[1]} कोच, भरने पर लगभग ${m[2]} लोग`],
    [/^Along the line at (.+)$/, (m) => `${m[1]} पर लाइन के साथ`],
    [/^about ([\d,]+) people enter on a (weekday|saturday|sunday or holiday)$/, (m) => `${{ weekday: "कार्यदिवस", saturday: "शनिवार", "sunday or holiday": "रविवार या छुट्टी" }[m[2]]} को लगभग ${m[1]} लोग आते हैं`],
    [/^Slide to see how many people enter and leave each hour, on a typical (weekday|saturday|sunday or holiday)\.$/, (m) => `स्लाइड करके देखें कि एक आम ${{ weekday: "कार्यदिवस", saturday: "शनिवार", "sunday or holiday": "रविवार या छुट्टी" }[m[1]]} पर हर घंटे कितने लोग आते और जाते हैं।`],
    [/^People entering \(solid\) and leaving \(light\) each hour, on a typical (weekday|saturday|sunday or holiday)\.$/, () => "हर घंटे आने वाले (गहरी लाइन) और निकलने वाले (हल्की लाइन) लोग, एक आम दिन पर।"],
    [/^Next: (.+)$/, (m) => `अगला: ${m[1]}`], [/^(\d+) m away$/, (m) => `${m[1]} मीटर दूर`],
    [/^Metro · (.+)$/, (m) => `मेट्रो · ${m[1]}`], [/^Train at (.+)$/, (m) => `${m[1]} पर ट्रेन`], [/^towards (.+)$/, (m) => `${m[1]} की ओर`],
    [/^bus e-ticket and metro ticket: (.+)$/, (m) => `बस ई-टिकट और मेट्रो टिकट: ${m[1]}`],
    [/^(bus ride times? .+), metro from the DMRC timetable$/, (m) => `${(tr1(m[1].replace(/^bus ride/, "ride")) ?? m[1])}, मेट्रो DMRC समय-सारणी से`],
    [/^Change to the (.+) at (.+), towards (.+)\. Walk about 3 minutes between platforms, then wait about (\d+) minutes? \((.+)\)\.$/, (m) => `${m[2]} पर ${m[1]} लें, ${m[3]} की ओर। प्लेटफ़ॉर्म बदलने में लगभग 3 मिनट पैदल, फिर लगभग ${min(m[4])} इंतज़ार (${tr1(m[5]) ?? m[5]})।`],
    [/^(Leave (.+) metro station|Get off at (.+)) and walk about (\d+) minutes?(?: \((\d+) m\))? to (.+), then wait about (\d+) minutes? \((.+)\)\.$/, (m) => `${m[2] ? `${m[2]} मेट्रो स्टेशन से निकलें` : `${m[3]} पर उतरें`} और लगभग ${min(m[4])}${m[5] ? ` (${m[5]} मीटर)` : ""} पैदल ${m[6].replace(/ metro station$/, " मेट्रो स्टेशन")} तक जाएँ, फिर लगभग ${min(m[7])} इंतज़ार (${tr1(m[8]) ?? m[8]})।`],
    [/^Change buses at (.+)\. Walk about 3 minutes, then wait about (\d+) minutes? \((.+)\)\.$/, (m) => `${m[1]} पर बस बदलें। लगभग 3 मिनट पैदल, फिर लगभग ${min(m[2])} इंतज़ार (${tr1(m[3]) ?? m[3]})।`],
    [/^Get off at (.+) and walk to (.+), about 3 minutes, then wait about (\d+) minutes? \((.+)\)\.$/, (m) => `${m[1]} पर उतरें और ${m[2]} तक पैदल जाएँ, लगभग 3 मिनट, फिर लगभग ${min(m[3])} इंतज़ार (${tr1(m[4]) ?? m[4]})।`],
    [/^From (.+) it's about ([\d.]+) km to (.+)\. No DTC bus in our data covers that last stretch\.$/, (m) => `${m[1]} से ${m[3]} लगभग ${m[2]} km है। हमारे डेटा में कोई DTC बस यह आख़िरी हिस्सा नहीं जाती।`],
    [/^(Walk|Cycle|Auto|Bike|By car) about (\d+) minutes? \(([\d.]+) (m|km)(?:, about ₹([\d.,]+))?\) to (.+?)\.( A long walk, so we've timed an auto\.)?$/, (m) => `${m[6].replace(/ metro station$/, " मेट्रो स्टेशन")} तक ${{ Walk: "पैदल", Cycle: "साइकिल से", Auto: "ऑटो से", Bike: "बाइक से", "By car": "कार से" }[m[1]]} लगभग ${min(m[2])} (${m[3]} ${m[4] === "km" ? "किमी" : "मीटर"}${m[5] ? `, लगभग ₹${m[5]}` : ""})।${m[7] ? " पैदल रास्ता लंबा है, इसलिए ऑटो का समय लिया है।" : ""}`],
    [/^Walk about (\d+) minutes? \((\d+) m\) to (.+) metro station\.$/, (m) => `${m[3]} मेट्रो स्टेशन तक लगभग ${min(m[1])} (${m[2]} मीटर) पैदल।`],
    [/^(comfortable|moderate|busy|packed)$/, (m) => lv(m[1])],
    [/^Wait about (\d+) minutes? \((a train every [\d.]+ minutes|trains run less often now)\), then (.+)$/, (m) => `लगभग ${min(m[1])} इंतज़ार (${tr1(m[2]) ?? "अभी ट्रेनें कम चल रही हैं"}), फिर ${tr1(m[3]) ?? m[3]}`],
    [/^· (.+)$/, (m) => { const x = tr1(m[1]); return x == null ? null : `· ${x}`; }],
    [/^([\d,]+) in · ([\d,]+) out$/, (m) => `${m[1]} आए · ${m[2]} निकले`],
    [/^(\d+) nearer stops? (?:has|have) no bus to (.+)\.$/, (m) => `${m[1]} नज़दीकी स्टॉप से ${m[2]} की कोई बस नहीं।`],
    [/^Transport Stack ETA didn't answer; bus ride time from bus GPS, metro from the DMRC timetable$/, () => "Transport Stack ETA से जवाब नहीं मिला; बस का समय बस GPS से, मेट्रो DMRC समय-सारणी से"],
    [/^(Busiest|Calmest) lines at (.+)$/, (m) => `${m[2]} पर सबसे ${m[1] === "Busiest" ? "ज़्यादा" : "कम"} भीड़ वाली लाइनें`],
    [/^Busiest at (.+)\.$/, (m) => `सबसे ज़्यादा भीड़ ${m[1]} पर।`],
    [/^(Calmer|Busier) than half an hour before\. Busiest at (.+)\.$/, (m) => `आधे घंटे पहले से ${m[1] === "Calmer" ? "कम" : "ज़्यादा"} भीड़। सबसे ज़्यादा भीड़ ${m[2]} पर।`],
    [/^About as busy as half an hour before\. Busiest at (.+)\.$/, (m) => `आधे घंटे पहले जितनी ही भीड़। सबसे ज़्यादा भीड़ ${m[1]} पर।`],
    [/^Towards (.+)$/, (m) => `${m[1]} की ओर`],
    [/^\(index (\d+)\)$/, (m) => `(सूचकांक ${m[1]})`],
    [/^Busiest stretch at (.+)$/, (m) => `${m[1]} पर सबसे व्यस्त हिस्सा`],
    [/^About ([\d,]+) people on each train\.$/, (m) => `हर ट्रेन में लगभग ${m[1]} लोग।`],
    [/^About (\d+) e-ticket riders on this stretch in the half hour\.$/, (m) => `आधे घंटे में इस हिस्से पर लगभग ${m[1]} ई-टिकट यात्री।`],
    [/^You'd board the (.+) at (.+), about (.+), when the last trains run there\. Check$/, (m) => `आप ${m[2]} से ${m[1]} लगभग ${m[3]} पर लेंगे, जब वहाँ आख़िरी ट्रेनें चलती हैं। देख लें`],
    [/^You'd board the (.+) at (.+), about (.+)\. Leave soon, and check$/, (m) => `आप ${m[2]} से ${m[1]} लगभग ${m[3]} पर लेंगे। जल्दी निकलें और देख लें`],
    [/^Near (.+)$/, (m) => `${m[1]} के पास`],
    [/^Traffic \+(\d+) min$/, (m) => `ट्रैफ़िक +${m[1]} मिनट`],
    [/^Clear roads −(\d+) min$/, (m) => `सड़कें खाली −${m[1]} मिनट`],
    [/^Live traffic from Google: (\d+)% (slower|faster) than usual, included$/, (m) => `Google से अभी का ट्रैफ़िक: आम दिनों से ${m[1]}% ${m[2] === "slower" ? "धीमा" : "तेज़"}, समय में जोड़ा गया`],
    [/^Bus stop · (\d+) routes?$/, (m) => `बस स्टॉप · ${m[1]} रूट`],
    [/^(\d+) m$/, (m) => `${m[1]} मीटर`], [/^([\d.]+) km$/, (m) => `${m[1]} km`],
    [/^Traffic (\d+)% (slower|faster)$/, (m) => `ट्रैफ़िक ${m[1]}% ${m[2] === "slower" ? "धीमा" : "तेज़"}`],
    [/^Traffic as usual$/, () => "ट्रैफ़िक आम जैसा"],
    [/^(-?\d+)°(?:, (.+))?\.$/, (m) => `${m[1]}°${m[2] ? `, ${m[2]}` : ""}।`],
    [/^Raining now\. Buses run slower in rain; the metro keeps its times\.$/, () => "अभी बारिश हो रही है। बारिश में बसें धीमी चलती हैं; मेट्रो अपने समय पर चलती है।"],
    [/^Rain likely around (.+)\. Leave a little early, or take the metro\.$/, (m) => `लगभग ${m[1]} बारिश की संभावना है। थोड़ा पहले निकलें, या मेट्रो लें।`],
    [/^Feels like (\d+)°\. Wait in the shade; the metro is cooler\.$/, (m) => `${m[1]}° जैसी गर्मी लग रही है। छाँव में इंतज़ार करें; मेट्रो ठंडी रहती है।`],
    [/^More about this$/, () => "इसके बारे में और"],
    [/^1 more route is hidden$/, () => "1 और रूट छिपा है"],
    [/^(\d+) more routes are hidden$/, (m) => `${m[1]} और रूट छिपे हैं`],
    [/^Live traffic from Google: about usual for this hour$/, () => "Google से अभी का ट्रैफ़िक: इस समय के लिए आम जैसा"],
    [/^Board (.+) here, about (.+)$/, (m) => `यहाँ से ${m[1]} लें, लगभग ${m[2]}`],
    [/^Change to (.+) here, about (.+)$/, (m) => `यहाँ ${m[1]} में बदलें, लगभग ${m[2]}`],
    [/^Get off here, about (.+)$/, (m) => `यहाँ उतरें, लगभग ${m[1]}`],
    [/^(Bus|Metro): (.+)\.$/, (m) => {
      const part = (x) => x.replace(/^arrives (\d+) min sooner$/, "$1 मिनट पहले पहुँचाए").replace(/^(₹[\d.,]+) cheaper$/, "$1 सस्ता").replace(/^less crowded$/, "कम भीड़");
      const xs = m[2].split(/, | and /).map(part);
      return `${m[1] === "Bus" ? "बस" : "मेट्रो"}: ${xs.length > 1 ? `${xs.slice(0, -1).join(", ")} और ${xs.at(-1)}` : xs[0]}।`;
    }],
    [/^(.+ Line|Airport Express|Rapid Metro) towards (.+)$/, (m) => `${m[1]}, ${m[2]} की ओर`],
    [/^(\d+) metro trips? to (.+)$/, (m) => `${m[2]} जाने की ${m[1]} मेट्रो ${m[1] === "1" ? "यात्रा" : "यात्राएँ"}`],
    [/^See (\d+) (metro|bus) trips?$/, (m) => `${m[1]} ${m[2] === "metro" ? "मेट्रो" : "बस"} ${m[1] === "1" ? "यात्रा" : "यात्राएँ"} देखें`],
    [/^route (.+)$/, (m) => `रूट ${m[1]}`],
    [/^Non-AC$/, () => "नॉन-AC"],
    [/^(\d+) of (\d+)$/, (m) => m[2] === "100" ? `100 में से ${m[1]}` : `${m[1]} / ${m[2]}`],
    [/^Trip (\d+): (.+)$/, (m) => `यात्रा ${m[1]}: ${m[2]}`],
    [/^[Ff]rom ([^·]+)$/, (m) => `${m[1]} से`],
    [/^Leave (\d+) minutes (earlier|later), at (.+), and the bus is about (\d+)% less crowded\.$/, (m) => `${m[1]} मिनट ${m[2] === "later" ? "बाद" : "पहले"}, ${m[3]} पर निकलें, बस में लगभग ${m[4]}% कम भीड़ होगी।`],
    [/^(\d+) ways? to (.+)$/, (m) => `${m[2]} जाने के ${m[1]} तरीके`],
    [/^(Weekday|Saturday|Sunday or holiday|Mon|Tue|Wed|Thu|Fri|Sat|Sun), (.+)$/, (m) => `${DAY[m[1]]}, ${m[2]}`],
    [/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun|Weekday) (\d.+)$/, (m) => `${DAY[m[1]]} ${m[2]}`],
    [/^([\d.]+) min$/, (m) => min(m[1])],
    [/^([\d.]+%), ([\d.]+)% of rides$/, (m) => `${m[1]}, ${m[2]}% सफ़र`],
    [/^(weekday|Saturday|Sunday) ([\d,]+)$/, (m) => `${{ weekday: "कार्यदिवस", Saturday: "शनिवार", Sunday: "रविवार" }[m[1]]} ${m[2]}`],
    [/^([\d.]+) km\/h on average$/, (m) => `औसतन ${m[1]} km/h`],
    [/^(\d+(?:\.\d+)?) min, (.+)$/, (m) => `${m[1]} मिनट, ${tr1(m[2]) ?? m[2]}`],
    [/^(Direct|(\d+) changes?), including about (\d+) minutes? waiting(?: and (\d+) minutes? walking)?$/, (m) =>
      `${m[1] === "Direct" ? "सीधी बस" : `${m[2]} बार बस बदलें`}, लगभग ${min(m[3])} इंतज़ार${m[4] ? ` और ${min(m[4])} पैदल` : ""} सहित`],
    [/^(Direct|(\d+) changes?)\. (?:Plus about (.+), )?(\d+) min door to door\.$/, (m) => {
      const plus = m[3] ? m[3].replace(/(\d+) minutes? waiting/, (_, n) => `${min(n)} इंतज़ार`).replace(/(\d+) minutes? walking/, (_, n) => `${min(n)} पैदल`).replace(/(\d+) minutes? by (auto|bike|car|cycle) to and from the stops/, (_, n, h) => `स्टॉप तक आने-जाने में ${{ auto: "ऑटो से", bike: "बाइक से", car: "कार से", cycle: "साइकिल से" }[h]} ${min(n)}`).replace(/ and /g, " और ") : "";
      return `${m[1] === "Direct" ? "सीधी, बिना बदले" : `${m[2]} बार बदलें`}। ${plus ? `साथ में लगभग ${plus}, ` : ""}घर से मंज़िल तक ${min(m[4])}।`;
    }],
    [/^Bus at (.+)$/, (m) => `${m[1]} पर बस`],
    [/^about (\d.+[ap]m)$/, (m) => `लगभग ${m[1]}`],
    [/^about (\d+) minutes?$/, (m) => `लगभग ${min(m[1])}`],
    [/^in about (\d+) minutes?, from the timetable$/, (m) => `लगभग ${min(m[1])} में, समय-सारणी से`],
    [/^in about (\d+) minutes?, from the planned feeder timetable$/, (m) => `लगभग ${min(m[1])} में, फ़ीडर की योजना वाली समय-सारणी से`],
    [/^from the timetable$/, () => "समय-सारणी से"], [/^from the live feed$/, () => "लाइव फ़ीड से"],
    [/^from (.+)$/, (m) => `${m[1]} से`],                       // "from Kashmere Gate" under a saved or recent trip
    [/^A bus every (\d+) minutes?$/, (m) => `हर ${min(m[1])} में एक बस`],
    [/^a bus every (\d+) minutes?$/, (m) => `हर ${min(m[1])} में एक बस`],
    [/^few buses at this time$/, () => "इस समय कम बसें"], [/^timetable not known$/, () => "समय-सारणी उपलब्ध नहीं"],
    [/^usually (\d+)–(\d+) min$/, (m) => `आमतौर पर ${m[1]}–${m[2]} मिनट`],
    [/^9 in 10 rides under (\d+) min, from real bus trips$/, (m) => `10 में से 9 सफ़र ${min(m[1])} से कम, असली बस यात्राओं से`],
    [/^(\d+) minutes? riding$/, (m) => `${min(m[1])} सफ़र`],
    [/^(\d+) minutes? on (.+)$/, (m) => `${m[2]} पर ${min(m[1])}`],
    [/^agrees with our (\d+) min from real bus trips$/, (m) => `असली बस यात्राओं से हमारे ${min(m[1])} से मेल खाता है`],
    [/^(\d+) min (longer|shorter) than our (\d+) min from real bus trips$/, (m) => `असली बस यात्राओं से हमारे ${min(m[3])} से ${min(m[1])} ${m[2] === "longer" ? "ज़्यादा" : "कम"}`],
    [/^You reach (.+) about (\d{1,2}:\d{2} [ap]m)\.$/, (m) => `आप ${m[1]} लगभग ${m[2]} पहुँचेंगे।`],
    [/^You reach (.+)$/, (m) => `आप ${m[1]} पहुँचेंगे`],
    [/^Live: bus due in (\d+) minutes?$/, (m) => `लाइव: बस ${min(m[1])} में`], [/^Live: bus at the stop$/, () => "लाइव: बस स्टॉप पर"],
    [/^(\d+) stops? away · about (\d+) min$/, (m) => `${m[1]} स्टॉप दूर · लगभग ${min(m[2])}`],
    [/^Next (.+) is (\d+) stops? away, due in about (\d+) minutes?$/, (m) => `अगली ${m[1]} ${m[2]} स्टॉप दूर है, लगभग ${min(m[3])} में आएगी`],
    [/^A (.+) is at the stop now$/, (m) => `एक ${m[1]} अभी स्टॉप पर है`],
    [/^This bus is running about (\d+) min (slower|faster) than usual$/, (m) => `यह बस आमतौर से लगभग ${min(m[1])} ${m[2] === "slower" ? "धीमी" : "तेज़"} चल रही है`],
    [/^Wait about (\d+) minutes? \((.+)\), then (.+)$/, (m) => `लगभग ${min(m[1])} इंतज़ार (${tr1(m[2]) ?? m[2]}), फिर ${tr1(m[3]) ?? m[3]}`],
    [/^Bus due in about (\d+) minutes? \(live\), then (.+)$/, (m) => `बस लगभग ${min(m[1])} में (लाइव), फिर ${tr1(m[2]) ?? m[2]}`],
    [/^Bus at the stop now \(live\), then (.+)$/, (m) => `बस अभी स्टॉप पर (लाइव), फिर ${tr1(m[1]) ?? m[1]}`],
    [/^(\d{1,2}:\d{2} [ap]m) to (\d{1,2}:\d{2} [ap]m)$/, (m) => `${m[1]} से ${m[2]}`],
    [/^(\d+) stops?$/, (m) => `${m[1]} स्टॉप`],
    [/^(comfortable|moderate|busy|packed), seat chance (\d+)%$/, (m) => `${lv(m[1])}, सीट की संभावना ${m[2]}%`],
    [/^(comfortable|moderate|busy|packed) from here$/, (m) => `यहाँ से ${lv(m[1])}`],
    [/^(Comfortable|Moderate|Busy|Packed) when you board, (\d+)% chance of a seat$/, (m) => `चढ़ते समय ${lv(m[1])}, सीट की ${m[2]}% संभावना`],
    [/^(Bus stop|Metro station) · (.+) · (\d+) min walk$/, (m) => `${m[1] === "Bus stop" ? "बस स्टॉप" : "मेट्रो स्टेशन"} · ${m[2].replace(/ m$/, " मीटर").replace(/ km$/, " किमी")} · ${m[3]} मिनट पैदल`],
    [/^([\d.]+) (m|km) from you$/, (m) => `आपसे ${m[1]} ${m[2] === "m" ? "मीटर" : "किमी"} दूर`],
    [/^\+(\d+) more$/, (m) => `+${m[1]} और`],
    [/^Show all recent searches \((\d+)\)$/, (m) => `सभी हाल की खोजें दिखाएँ (${m[1]})`],
    [new RegExp(`^To the next stop: ${CRX}$`), (m) => `अगले स्टॉप तक: ${cr(m[1])}`],
    [/^Change buses at (.+)\. Walk about 3 minutes, then wait about (\d+) minutes? \((.+)\)\.$/, (m) => `${m[1]} पर बस बदलें। लगभग 3 मिनट पैदल, फिर लगभग ${min(m[2])} इंतज़ार (${tr1(m[3]) ?? m[3]})।`],
    [/^Get off at (.+) and walk to (.+), about 3 minutes, then wait about (\d+) minutes? \((.+)\)\.$/, (m) => `${m[1]} पर उतरें और ${m[2]} तक पैदल जाएँ, लगभग 3 मिनट, फिर लगभग ${min(m[3])} इंतज़ार (${tr1(m[4]) ?? m[4]})।`],
    [/^Walk about (\d+) minutes? \((\d+) m\) to (.+)\.$/, (m) => `${m[3]} तक लगभग ${min(m[1])} (${m[2]} मीटर) पैदल।`],
    [/^Walk about (\d+) minutes? to (.+)\.$/, (m) => `${m[2]} तक लगभग ${min(m[1])} पैदल।`],
    [/^Feeder (F-\d{3}-\d)$/, (m) => `फ़ीडर ${m[1]}`], [/^Feeder stop (\d+)$/, (m) => `फ़ीडर स्टॉप ${m[1]}`], [/^Feeder at Feeder stop (\d+)$/, (m) => `फ़ीडर स्टॉप ${m[1]} पर फ़ीडर`],
    [/^To (.+) metro · stop (\d+) of (\d+) · ([\d.]+) km$/, (m) => `${m[1]} मेट्रो तक · ${m[3]} में से ${m[2]}वाँ स्टॉप · ${m[4]} किमी`],
    [/^The metro isn't running at (.+)$/, (m) => `${m[1]} पर मेट्रो नहीं चल रही`], [/^Trains between these places start at about (.+)\. Plan for the first train, or see the buses\.$/, (m) => `इन जगहों के बीच ट्रेनें लगभग ${m[1]} से शुरू होती हैं। पहली ट्रेन के लिए योजना बनाएँ, या बसें देखें।`], [/^Plan for (\d{1,2}:\d{2} [ap]m)$/, (m) => `${m[1]} के लिए योजना बनाएँ`], [/^then ([\d, ]+) min$/, (m) => `फिर ${m[1]} मिनट में`], [/^In (\d+) min$/, (m) => `${min(m[1])} में`], [/^First bus at (.+)$/, (m) => `पहली बस ${m[1]} पर`],
    [/^Every (\d+) min · (\d+) min to the station$/, (m) => `हर ${min(m[1])} · स्टेशन तक ${min(m[2])}`],
    [/^Planned timetable, not live: every (\d+) min at peak \(7 to 11 am, 5 to 9 pm\), every (\d+) min otherwise, 6 am to 10 pm\.$/, (m) => `योजना की समय-सारणी, लाइव नहीं: भीड़ के समय (सुबह 7 से 11, शाम 5 से 9) हर ${min(m[1])}, बाकी समय हर ${min(m[2])}, सुबह 6 से रात 10 बजे तक।`],
    [/^Feeder in about (\d+) minutes? \((.+)\), then (.+)$/, (m) => `फ़ीडर लगभग ${min(m[1])} में (${tr1(m[2]) ?? m[2]}), फिर ${tr1(m[3]) ?? m[3]}`],
    [/^Feeder due now \((.+)\), then (.+)$/, (m) => `फ़ीडर अभी आने वाली है (${tr1(m[1]) ?? m[1]}), फिर ${tr1(m[2]) ?? m[2]}`],
    [/^The feeder stops at the station gate\. Walk in to the platform, about (\d+) minutes?, then wait about (\d+) minutes? \((.+)\)\.$/, (m) => `फ़ीडर स्टेशन के गेट पर रुकती है। प्लेटफ़ॉर्म तक लगभग ${min(m[1])} पैदल, फिर लगभग ${min(m[2])} इंतज़ार (${tr1(m[3]) ?? m[3]})।`],
    [/^All (\d+) stations$/, (m) => `सभी ${m[1]} स्टेशन`],
    [/^It starts at a stop on the planned feeder (F-\d{3}-\d), too far to walk to the metro\. Tap Show metro to find the trip\.$/, (m) => `यह योजना वाली फ़ीडर ${m[1]} के एक स्टॉप से शुरू होती है, जहाँ से मेट्रो पैदल दूर है। यात्रा देखने के लिए "मेट्रो दिखाएँ" दबाएँ।`],
    [/^Leave (.+) metro station\. The feeder stops at the station gate, about (\d+) minutes? from the platform, then wait about (\d+) minutes? \(a bus every (\d+) minutes?\)\.$/, (m) => `${m[1]} मेट्रो स्टेशन से बाहर निकलें। फ़ीडर स्टेशन के गेट पर रुकती है, प्लेटफ़ॉर्म से लगभग ${min(m[2])}; फिर लगभग ${min(m[3])} इंतज़ार (हर ${min(m[4])} में एक बस)।`],
    [/^(F-\d{3}-\d) to (.+) metro$/, (m) => `${m[1]}, ${m[2]} मेट्रो तक`],
    [/^Feeder stop (\d+), (.+) from you · (\d+) bus(?:es)? on the road$/, (m) => `फ़ीडर स्टॉप ${m[1]}, आपसे ${m[2]} · सड़क पर ${m[3]} बसें`],
    [/^(Location is off, so this shows the buses around Rajiv Chowk\. )?(?:(\d+) feeder routes? within 1 km\.|(No feeder stop within 1 km\. The nearest routes:)) (?:Updated (\d{1,2}:\d{2} [ap]m)\.|(Feeders run 6 am to 10 pm\.)|A weekday morning, (\d{1,2}:\d{2} [ap]m)\.)$/, (m) => `${m[1] ? "लोकेशन बंद है, इसलिए राजीव चौक के आसपास की बसें दिख रही हैं। " : ""}${m[2] ? `1 किमी में ${m[2]} फ़ीडर रूट।` : "1 किमी में कोई फ़ीडर स्टॉप नहीं। सबसे पास के रूट:"} ${m[4] ? `${m[4]} पर अपडेट।` : m[6] ? `कामकाजी दिन की सुबह, ${m[6]}।` : "फ़ीडर सुबह 6 से रात 10 बजे तक चलती हैं।"}`],
    [/^to (.+) metro · every (\d+) min(?: · towards (.+) (in (\d+) min|at (\d{1,2}:\d{2} [ap]m)|due now))?$/, (m) => `${m[1]} मेट्रो तक · हर ${min(m[2])}${m[3] ? ` · ${m[3]} की ओर ${m[5] ? `${min(m[5])} में` : m[6] ? `${m[6]} पर` : "अभी"}` : ""}`],
    [/^In (\d+) min$/, (m) => `${min(m[1])} में`], [/^At (\d{1,2}:\d{2} [ap]m)$/, (m) => `${m[1]} पर`], [/^Due now$/, () => "अभी आने वाली है"],
    [/^(Bus|Metro) crowd (right now|at (\d{1,2}:\d{2} [ap]m))$/, (m) => `${m[1] === "Bus" ? "बस" : "मेट्रो"} में भीड़ ${m[3] ? `${m[3]} पर` : "अभी"}`],
    [/^When you arrive, a feeder bus from (.+) metro station$/, (m) => `पहुँचने पर, ${m[1]} मेट्रो स्टेशन से फ़ीडर बस`], [/^(F-\d{3}-\d), to Feeder stop (\d+)$/, (m) => `${m[1]}, फ़ीडर स्टॉप ${m[2]} तक`],
    [/^Every (\d+) min · (\d+) min (to the station|ride)$/, (m) => `हर ${min(m[1])} · ${m[3] === "ride" ? "सफ़र" : "स्टेशन तक"} ${min(m[2])}`],
    [/^A feeder bus to (.+) metro station$/, (m) => `${m[1]} मेट्रो स्टेशन तक फ़ीडर बस`], [/^(F-\d{3}-\d), from Feeder stop (\d+)$/, (m) => `${m[1]}, फ़ीडर स्टॉप ${m[2]} से`],
    [/^(F-\d{3}-\d) from Feeder stop (\d+) to (.+) metro station$/, (m) => `${m[1]}, फ़ीडर स्टॉप ${m[2]} से ${m[3]} मेट्रो स्टेशन तक`],
    [/^Every (\d+) min · (\d+) min to the station · you reach (.+) about (\d{1,2}:\d{2} [ap]m)$/, (m) => `हर ${min(m[1])} · स्टेशन तक ${min(m[2])} · ${m[3]} लगभग ${m[4]} पहुँचेंगे`], [/^(.+) metro to (.+)$/, (m) => `${m[1]} मेट्रो से ${m[2]}`],
    [/^(\d+) min at peak \(7 to 11 am, 5 to 9 pm\), (\d+) min otherwise$/, (m) => `भीड़ के समय (सुबह 7 से 11, शाम 5 से 9) ${min(m[1])}, बाकी समय ${min(m[2])}`],
    [/^(\d+) min at peak, (\d+) min otherwise$/, (m) => `भीड़ के समय ${min(m[1])}, बाकी समय ${min(m[2])}`],
    [/^([\d.]+) km, ([\d.]+) km · (\d+) and (\d+) stops$/, (m) => `${m[1]} किमी, ${m[2]} किमी · ${m[3]} और ${m[4]} स्टॉप`],
    [/^(\d+), each about (\d+) km a day$/, (m) => `${m[1]}, हर बस दिन में लगभग ${m[2]} किमी`],
    [/^at the terminal; lowest (\d+) km of range left$/, (m) => `टर्मिनल पर; कम से कम ${m[1]} किमी की रेंज बची रहती है`],
    [/^([\d,]+) buildings within (\d+) m of a stop$/, (m) => `स्टॉप से ${m[2]} मीटर के अंदर ${m[1]} इमारतें`],
    [/^one ticket per bus: (.+)$/, (m) => `हर बस का अलग टिकट: ${m[1]}`],
    [/^(\d+) more routes? also runs? between these stops\. (?:They're|It's) hidden because (?:their|its) October ticket data is too thin to trust (?:their|its) times\.$/, (m) => `इन स्टॉप के बीच ${m[1]} और रूट भी चलते हैं। अक्टूबर का टिकट डेटा कम होने से उनके समय पर भरोसा नहीं, इसलिए वे छिपाए गए हैं।`],
    [/^(.+) and (.+) are about (\d+) m apart\. It's quicker to walk than to wait for a bus\.$/, (m) => `${m[1]} और ${m[2]} लगभग ${m[3]} मीटर दूर हैं। बस का इंतज़ार करने से पैदल जाना जल्दी है।`],
    [/^(.+) and (.+) are about ([\d.]+) (m|km) apart, around (\d+) minutes? on foot\. That's quicker than going into the metro\.$/, (m) => `${m[1]} और ${m[2]} लगभग ${m[3]} ${m[4] === "m" ? "मीटर" : "किमी"} दूर हैं, पैदल लगभग ${min(m[5])}। यह मेट्रो में जाने से जल्दी है।`],
    [new RegExp(`^Leave at (.+), ${CRX}$`), (m) => `${m[1]} पर निकलें, ${cr(m[2])}`],
    [new RegExp(`^(.+), ${CRX}$`), (m) => `${m[1]}, ${cr(m[2])}`],
    [new RegExp(`^(.*?) ?· ${CRX}$`), (m) => `${m[1]} · ${cr(m[2])}`.trimStart()],
    [new RegExp(`^ · ${CRX} · about (\\d+) min$`), (m) => ` · ${cr(m[1])} · लगभग ${m[2]} मिनट`],
    [/^(.+) then (.+)$/, (m) => `${m[1]}, फिर ${m[2]}`],
    [/^Route (.+), (AC|non-AC)$/, (m) => `रूट ${m[1]}, ${m[2] === "AC" ? "AC" : "नॉन-AC"}`],
    [/^Route (.+) (up|down)$/, (m) => `रूट ${m[1]} (${m[2] === "up" ? "अप" : "डाउन"})`],
    [/^([\d,]+) e-tickets(?: in October)?$/, (m) => `${m[0].includes("October") ? "अक्टूबर में " : ""}${m[1]} ई-टिकट`],
    [/^Crowding at (.+), (weekday|Saturday|Sunday or holiday)$/, (m) => `${m[1]} पर भीड़, ${DAY[m[2]] || m[2]}`],
    [/^Along the route at (.+)$/, (m) => `${m[1]} पर रूट के साथ`], [/^Along the route at$/, () => "रूट के साथ, समय"],
    [/^(\d+) routes?$/, (m) => `${m[1]} रूट`], [/^([\d,]+) trips in October$/, (m) => `अक्टूबर में ${m[1]} यात्राएँ`],
    [/^(\d+) route directions?$/, (m) => `${m[1]} रूट दिशाएँ`], [/^([\d,]+) trips started or ended here in October$/, (m) => `अक्टूबर में ${m[1]} यात्राएँ यहाँ शुरू या ख़त्म हुईं`],
    [/^(\d+) more stops?$/, (m) => `आगे ${m[1]} स्टॉप`],
    [/^Getting (calmer|busier), (down|up) ([\d.]+)$/, (m) => `${m[1] === "calmer" ? "भीड़ घट रही" : "भीड़ बढ़ रही"}, ${m[3]} ${m[2] === "down" ? "कम" : "ज़्यादा"}`],
    [/^([\d.]+) times busier$/, (m) => `${m[1]} गुना ज़्यादा भीड़`], [/^([\d.]+) to ([\d.]+) times$/, (m) => `${m[1]} से ${m[2]} गुना`],
    [/^([\d.]+) to ([\d.]+)%?$/, (m) => `${m[1]} से ${m[2]}${m[0].endsWith("%") ? "%" : ""}`],
    [/^([\d.:]+(?: [ap]m)?) or ([\d.:]+(?: [ap]m)?)$/, (m) => `${m[1]} या ${m[2]}`],
    [/^correlation ([\d.]+) or higher$/, (m) => `सहसंबंध ${m[1]} या अधिक`],
    [/^(\d+) Oct, (\d+) Oct$/, (m) => `${m[1]} अक्टूबर, ${m[2]} अक्टूबर`],
    [/^([\d.]+)% of tickets$/, (m) => `${m[1]}% टिकट`], [/^([\d.]+)% of rides$/, (m) => `${m[1]}% सफ़र`],
    [/^(\d+) on (\d+) routes$/, (m) => `${m[2]} रूटों पर ${m[1]}`],
    [/^Busiest route, (.+)$/, (m) => `सबसे व्यस्त रूट, ${m[1]}`],
    [/^(\d+) full weeks of October weekdays, compared with each other$/, (m) => `अक्टूबर के ${m[1]} पूरे हफ़्तों के कार्यदिवस, आपस में तुलना`],
    [/^Ride times checked against ([\d,]+) real rides on 16 October \(a day left out of the model\), typical error$/, (m) => `16 अक्टूबर के ${m[1]} असली सफ़रों पर जाँचा गया समय (यह दिन मॉडल में नहीं था), आम ग़लती`],
    [/^Transport Stack ETA Calculator on (\d+) of the same real rides: typical error, within 5 minutes$/, (m) => `उन्हीं असली सफ़रों में से ${m[1]} पर Transport Stack ETA Calculator: आम ग़लती, 5 मिनट के भीतर`],
    [/^Crowding comes from ([\d,]+) ONDC e-tickets on Delhi buses, 1 to 31 October 2026\. Travel times come from the real length of each route and from bus GPS: about ([\d,]+) buses tracked on (.+)\. These checks show how far each part can be trusted\.$/,
      (m) => `भीड़ 1 से 31 अक्टूबर 2026 के दिल्ली बसों के ${m[1]} ONDC ई-टिकटों से है। यात्रा का समय हर रूट की असली लंबाई और बस GPS से है: ${m[3].replace(/Oct/g, "अक्टूबर")} को लगभग ${m[2]} बसें ट्रैक हुईं। ये जाँचें बताती हैं कि हर हिस्से पर कितना भरोसा किया जा सकता है।`],
    [/^E-tickets are only some of the riders, (.+)$/, () => "ई-टिकट कुछ ही यात्रियों के हैं, इसलिए सूचकांक लोगों को गिनता नहीं, भीड़ की तुलना करता है। पिंक पास पर मुफ़्त यात्रा करने वाली महिलाएँ, और काग़ज़ी व पास टिकट, डेटा में बिल्कुल नहीं हैं, इसलिए असली बसें दिखाए गए से ज़्यादा भरी हो सकती हैं। 600 से कम टिकट वाले रूट 'कम डेटा' दिखाए गए हैं। कुछ रूट (लगभग 2% टिकट) मौजूदा समय-सारणी में नहीं हैं, इसलिए उनका समय सिर्फ़ आख़िरी स्टॉप से है। शनिवार का समय कार्यदिवस और रविवार का औसत है, क्योंकि शनिवार का GPS नहीं लिया गया। लाइव बस न दिखे तो इंतज़ार DTC समय-सारणी से है; असली बसें साथ-साथ आ सकती हैं या देर से चल सकती हैं। सफ़र का समय अक्टूबर का है; असामान्य ट्रैफ़िक वाले दिन यह अलग होगा।"],
    [/^Seat Signal is built for the Transport Stack Hackathon 2026, Delhi, (.+)$/, () => "Seat Signal, Transport Stack Hackathon 2026, दिल्ली के लिए बना है, समस्या 2: भीड़ जानने वाला यात्रा प्लानर। डेटा: Transport Stack और IIIT दिल्ली का ONDC बस ई-टिकट डेटा। API दस्तावेज़:"],
    [/^Bus (.+), at (.+)$/, (m) => `बस ${m[1]}, ${m[2]} पर`],
    [/^Street view near (.+)$/, (m) => `${m[1]} के पास स्ट्रीट व्यू`],
    [/^Photo from (\d{4})$/, (m) => `${m[1]} की फ़ोटो`],
    [/^Live bus (.+) to (.+)$/, (m) => `लाइव बस ${m[1]}, ${m[2]} की ओर`],
    [/^seen (\d+) (s|min) ago(?:, (.+))?$/, (m) => `${m[1]} ${m[2] === "s" ? "सेकंड" : "मिनट"} पहले दिखी${m[3] ? `, ${(tr1("This bus is " + m[3]) ?? m[3]).replace(/^यह बस /, "")}` : ""}`],
    [/^(\d+) buses on this route right now, shown on the map$/, (m) => `इस रूट पर अभी ${m[1]} बसें, नक्शे पर दिखाई गईं`],
    [/^1 bus on this route right now, shown on the map$/, () => "इस रूट पर अभी 1 बस, नक्शे पर दिखाई गई"],
  ];
  function whenHi(w) {
    if (w === "right now") return "अभी";
    const m = w.match(/^on (a weekday|Saturday|a Sunday or holiday) at (.+)$/);
    return m ? `${{ "a weekday": "कार्यदिवस", Saturday: "शनिवार", "a Sunday or holiday": "रविवार या छुट्टी" }[m[1]]} को ${m[2]} पर` : w;
  }
  function tr1(t) {
    if (t in EXACT) return EXACT[t];
    for (const [re, f] of R) { const m = t.match(re); if (m) { const out = f(m); if (out != null) return out; } }
    return null;
  }
  function tr(t) {
    const one = tr1(t);
    if (one != null) return one;
    if (t.includes(" · ")) {                                      // "13 stops · ₹18 · comfortable, seat chance 66%"
      let changed = false;
      const parts = t.split(" · ").map((p) => { const x = tr1(p); if (x != null) { changed = true; return x; } return p; });
      if (changed) return parts.join(" · ");
    }
    const m = t.match(/^(.+) to (.+)$/);                           // "Badarpur Border (T) to Kapashera Border"
    if (m && /^[A-Z0-9]/.test(m[1]) && /^[A-Z0-9]/.test(m[2]) && !/[.!?]$/.test(t)) return `${m[1]} से ${m[2]}`;
    return null;
  }

  const orig = new WeakMap();                                      // node -> its English, to switch back
  const origAttr = new WeakMap();
  const SKIP = ".plate, script, style, .leaflet-tile-pane, textarea";
  const ATTRS = ["placeholder", "aria-label", "title"];
  let on = false, obs = null;
  // short labels where space is tight: the top navigation and the phone tab bar
  const NAV = { "Plan a trip": "यात्रा", "Best time": "सही समय", "How we know": "हमारा डेटा", "Plan": "प्लान" };
  function doText(n) {
    if (!n.parentElement || n.parentElement.closest(SKIP)) return;
    const raw = n.nodeValue, t = raw.trim();
    if (!t || !/[A-Za-z]/.test(t)) return;
    const h = (n.parentElement.closest(".nav, .tabbar") && NAV[t]) || tr(t);
    if (h != null && h !== t) { orig.set(n, raw); n.nodeValue = raw.replace(t, h); }
  }
  function doEl(el) {
    if (el.closest && el.closest(SKIP)) return;
    for (const a of ATTRS) {
      const v = el.getAttribute && el.getAttribute(a);
      if (!v || !/[A-Za-z]/.test(v)) continue;
      const h = tr(v.trim());
      if (h != null && h !== v) { const o = origAttr.get(el) || {}; o[a] = v; origAttr.set(el, o); el.setAttribute(a, h); }
    }
  }
  function walk(root) {
    if (root.nodeType === 3) return doText(root);
    if (root.nodeType !== 1) return;
    doEl(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n; while ((n = w.nextNode())) n.nodeType === 3 ? doText(n) : doEl(n);
  }
  function apply() {
    document.documentElement.lang = on ? "hi" : "en";
    if (on) {
      walk(document.body);
      obs = obs || new MutationObserver((ms) => { for (const m of ms) { if (m.type === "characterData") doText(m.target); else if (m.type === "attributes") doEl(m.target); else m.addedNodes.forEach(walk); } });
      obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    } else if (obs) {
      obs.disconnect();
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      let n; while ((n = w.nextNode())) {
        if (n.nodeType === 3 && orig.has(n)) n.nodeValue = orig.get(n);
        else if (n.nodeType === 1 && origAttr.has(n)) { for (const [a, v] of Object.entries(origAttr.get(n))) n.setAttribute(a, v); origAttr.delete(n); }
      }
    }
    document.querySelectorAll("[data-lang]").forEach((b) => {
      const short = b.classList.contains("lang-btn");                // the top-bar button: two letters
      b.textContent = on ? (short ? "EN" : "English") : (short ? "हि" : "हिंदी"); b.setAttribute("aria-label", on ? "Switch to English" : "हिंदी में देखें"); b.setAttribute("lang", on ? "en" : "hi"); });
  }
  const saved = (() => { try { return JSON.parse(localStorage.getItem("ss-lang")); } catch { return null; } })();
  on = saved ? saved === "hi" : (navigator.language || "").toLowerCase().startsWith("hi");
  window.ssLang = { tr, get hindi() { return on; },
    set(hi) { on = hi; try { localStorage.setItem("ss-lang", JSON.stringify(hi ? "hi" : "en")); } catch {} apply(); } };
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-lang]"); if (b) { e.preventDefault(); window.ssLang.set(!on); } });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply); else apply();
})();
