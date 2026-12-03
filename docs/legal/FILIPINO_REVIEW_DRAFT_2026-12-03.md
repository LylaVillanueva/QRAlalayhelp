# Mga Draft na Salin sa Filipino — Para sa Pagsusuri

**Katayuan:** Hindi pa aprubado. Para lamang sa pagsusuri ng capstone adviser at tagasuri ng privacy/legal na usapin. Hindi ginagamit ng mobile app o website ang mga salin sa ibaba; nananatiling Ingles ang kasalukuyang legal na teksto hanggang maaprubahan ang katumbas na salin.

Hindi itinatalaga ng dokumentong ito kung sino ang personal information controller. Nananatiling kailangang kumpirmahin ng capstone adviser ang pagtatalaga at ang pinal na legal na batayan ng mga pahayag.

## Tungkol sa QRAlalay

Ang QRAlalay ay isang **Capstone System Prototype** para sa pagtulong sa komunidad at muling pag-uugnay sa mga residente. Binuo ito ng QRAlalay Student Research Team bilang Undergraduate Capstone Project sa Technological University of the Philippines (TUP). Ang lugar ng pag-aaral ay Barangay 206, Tondo, Maynila, Pilipinas.

Inilalarawan lamang ng mga pagtukoy sa TUP at Barangay 206 ang kontekstong pang-akademiko at lugar ng pag-aaral. Hindi nito sinasabing opisyal na pinatatakbo, ineendorso, o pag-aari ng TUP o Barangay 206 ang QRAlalay.

Gumagamit ang QRAlalay ng teknolohiyang QR upang makatulong sa koordinasyon ng mga miyembro ng komunidad, guardian, opisyal ng barangay, at responder. Hango ito sa diwa ng bayanihan at layuning makatulong sa pangangalagang pangkomunidad na ginagamitan ng teknolohiya.

**Teknolohiya na may malasakit.**

Ang QRAlalay ay prototype ng capstone project. Hindi ito opisyal na serbisyong pang-dispatch sa emerhensiya at hindi ito kapalit ng propesyonal na tulong pang-emergency. Para sa mga tanong, suporta, o usapin sa privacy, sumulat sa qralalayhelp@gmail.com o bumisita sa https://www.qralalay.app.

## Paunawa at kumpirmasyon para sa litrato ng residente

### Paunawa

Bago kumuha o mag-upload ng litrato, ipaliwanag na pribado itong itatago para sa pagkilala at pagtulong sa residente, makikita lamang ng mga awtorisadong gumagamit ng QRAlalay, at hindi ipapakita sa pampublikong pahina kapag ini-scan ang QR.

### Mga pagpipilian sa pagtatala

- **Sino ang nagbigay ng pahintulot:** ang residente / awtorisadong kinatawan.
- **Paano kinumpirma:** personal na pasalita / sinuri ang nakasulat na pahintulot.
- **Kumpirmasyon ng nagtatala:** “Kinumpirma ko ang piniling pinagmulan at paraan ng pahintulot, at sinuri ko ang awtoridad ng kinatawan kung naaangkop.”

Itinatala ng sistema ang piniling pinagmulan, paraan, bersyon ng paunawa, oras ng pagtatala, at opisyal na nagtala. Ang tala ay kumpirmasyon ng operator tungkol sa ginawa niyang pagsusuri; hindi ito independiyenteng patunay o legal na pagpapasya na may bisa ang pahintulot o awtoridad ng kinatawan.

## Paunawa sa Privacy

### Sino ang saklaw nito

Ang QRAlalay ay Capstone System Prototype na binuo ng QRAlalay Student Research Team bilang Undergraduate Capstone Project sa Technological University of the Philippines (TUP). Ang lugar ng pag-aaral ay Barangay 206, Tondo, Maynila, Pilipinas. Hindi ipinapahayag na opisyal na pinatatakbo, ineendorso, o pag-aari ng TUP o Barangay 206 ang proyekto. Hindi pa kumpirmado ng capstone adviser kung sino ang itatalaga bilang personal information controller.

Saklaw ng paunawang ito ang mga opisyal ng barangay, guardian, responder ng barangay, at mga taong nag-i-scan ng QR code ng residente. Ang mga account ay inihahanda ng awtorisadong kawani; walang pampublikong pagpaparehistro.

### Impormasyong itinatala

Para sa mga account: pangalan, numero ng telepono o email na ginagamit na login, at tungkulin. Para sa mga residenteng itinatala ng awtorisadong kawani: pangalan, petsa ng kapanganakan, numero ng telepono, tirahan, kategorya ng residente, tagubilin para sa pagtulong, setting para sa pampublikong pagpapakita, at pribadong litrato. Maaaring magpahiwatig ng sensitibong impormasyon ang kategorya at mga tagubilin kaya dapat maingat na pangasiwaan ang mga ito. Kasama sa tala ng guardian ang inaprubahang ugnayan sa residente at mga detalye sa pakikipag-ugnayan.

Makikita sa pampublikong pag-scan ang katayuan ng card, barangay na nag-isyu nito, at mga kumpirmadong numero ng barangay. Ipapakita lamang ang pangalan o tagubilin sa pagtulong kung inaprubahan ang pampublikong pagpapakita.

Kapag humihingi ng tulong, maaaring magbigay ang humihiling ng maikling tala, palatandaan sa lugar, at lokasyon ng sariling device kung malinaw siyang pumayag at pinapayagan ito ng device. Pinoproseso rin ang kinakailangang teknikal na datos para makatulong sa pagpigil ng maling paggamit at mapanatili ang audit record. Hindi hinihingi ng pampublikong form ang pangalan ng humihiling o paglikha ng account.

### Paggamit at pagbabahagi

Ginagamit ang impormasyon upang patakbuhin ang proseso ng pagtulong sa residente, iugnay ang guardian at opisyal ng barangay, magtalaga at mag-ugnay ng responder, at magpanatili ng audit record. Hindi ito ginagamit para sa advertising at hindi ito ibinebenta.

Gumagamit ang backend ng Supabase para sa authentication, database, pribadong imbakan ng litrato, at server functions. Ang paghatid ng email code ay nakadepende sa naka-configure na Supabase Auth email provider. Pribadong nakaimbak ang mga litrato at ipinapakita lamang sa pamamagitan ng link na may takdang bisa. Maaaring magrehistro ang app ng device para sa push notification; nakadepende ang paghatid nito sa configuration, pahintulot ng device, network, at serbisyo ng barangay.

Gumagamit ang mapa sa mobile app ng MapLibre at mga tile mula sa OpenFreeMap. Natatanggap ng map provider ang bahagi ng mapa at mga coordinate na kailangan upang maipakita ito. Hindi ipinapadala rito ng QRAlalay ang pangalan ng residente, QR credential, o credential ng assistance request. Kapag pinili ang **Get Directions**, bubuksan ang panlabas na URL ng Google Maps na may napiling mga coordinate; matatanggap ng Google Maps ang mga coordinate na iyon. Maaaring makatanggap ng coordinate ang serbisyo ng device para sa reverse geocoding; lokal na ipinapakita ang resulta at hindi ito iniimbak ng QRAlalay.

### Pampublikong pag-scan at tulong

Ipinapakita ng pampublikong tugon sa QR kung aktibo ang card, kung aling barangay ang nag-isyu nito, at ang mga kumpirmadong numero ng barangay. Ipinapakita lamang ang pangalan o tagubilin sa pagtulong kung inaprubahan ang pampublikong pagpapakita. Hindi ipinapakita ang tirahan, pribadong detalye ng residente, numero ng guardian, o buong resident record.

Opsyonal ang lokasyon ng device at hindi ito kumpirmadong lokasyon ng residente. Nagtatapos ang live location sharing kapag pinahinto ito, kinansela ang kahilingan, natugunan ang kaugnay na kondisyon ng kaligtasan, naisara ang kaso, o nag-expire ang 30 minutong session. Sa kasalukuyang configuration, matatanggal ang eksaktong coordinate pag-expire ng orihinal na session. Hindi iniimbak ang galaw o movement history. Hindi naka-enable ang mas matagal na pag-iingat ng historical location. Kung aprubahan ang mas mahabang pag-iingat sa hinaharap, dapat munang ipaliwanag ang layunin, tagal, awtorisadong makakakita, at hiwalay na pahintulot.

Nagtatago ang website ng random na request code sa session storage ng browser upang maiwasan ang dobleng pagpapadala kapag nag-retry at upang matingnan o makansela ng humihiling ang sarili niyang request. Naaalala rin nito ang piniling wika. Walang advertising o analytics tracker ang website; lokal na inihahatid ang mga font nito.

### Pag-iingat at privacy request

Iniingatan ang tala ng account at residente habang aktibo ang mga ito sa barangay. Pinananatili rin ang mga incident, scan, at audit record bilang bahagi ng tala ng pagtugon. Sinusuri pa ang pormal na panahon ng pag-iingat, lalo na para sa mga lumang record, tala, palatandaan sa lugar, at case audit history. Ia-update ito matapos makumpirma ng capstone adviser at mga kaugnay na stakeholder.

Para sa tanong o kahilingan tungkol sa personal na impormasyon, sumulat sa QRAlalay Student Research Team sa qralalayhelp@gmail.com. Hindi pa kumpirmado ng capstone adviser kung sino ang itatalaga bilang personal information controller. Maaari ring idulog ng residente o guardian ang kahilingan sa pagwawasto sa barangay staff na namamahala sa resident record.

Nililimitahan ang access ayon sa tungkulin at saklaw ng barangay. Inaaprubahan ng awtorisadong opisyal ang ugnayan ng guardian sa oras ng pag-link; kailangan pa ring matugunan ng guardian ang kumpirmasyon ng email at mga kinakailangan sa pag-aktibo ng account bago magkaroon ng access sa impormasyon ng residente. Limitado sa itinalagang kaso ang access ng responder. Huwag ibahagi ang verification code.

## Mga Tuntunin sa Paggamit

### Mga account

Inihahanda ng awtorisadong kawani ng barangay ang mga account para sa mga beripikadong opisyal, guardian, at responder. Pananagutan ng may-ari ng account na panatilihing ligtas ang device na ginagamit sa pag-sign in at tiyaking tama ang impormasyong ipinapasok sa pamamagitan ng account.

### Hindi kapalit ng serbisyong pang-emergency

Tumutulong ang QRAlalay sa pag-uugnay ng pagtugon sa antas ng barangay. Hindi ito kapalit ng pagtawag sa 911 o sa lokal na emergency hotline. Nakadepende ang pagdating ng alerto sa koneksyon ng network, setting ng device, at pahintulot para sa notification. Sa sitwasyong nagbabanta sa buhay, direktang tumawag muna sa serbisyong pang-emergency.

### Wastong paggamit

Gamitin lamang ang app para sa layunin nito: pagtatala at pagsubaybay sa mga residente at pagtugon sa tunay na pag-scan ng QR. Maaaring i-deactivate ng barangay office ang account na nagsusumite ng huwad na alerto o tumitingin ng resident data na lampas sa saklaw ng tungkulin nito.

### Pagkakaroon ng serbisyo at pagbabago

Maaaring pansamantalang hindi magamit ang prototype dahil sa maintenance, pagkawala ng network, o paghinto ng serbisyo ng ibang provider. Kung magbago ang mga tuntuning ito sa paraang nakaaapekto sa paggamit ng datos, ia-update ang pahinang ito at ang petsa ng pagsusuri.

Para sa suporta o tanong tungkol sa mga tuntunin, sumulat sa qralalayhelp@gmail.com. Bisitahin ang https://www.qralalay.app para sa impormasyon tungkol sa proyekto.
