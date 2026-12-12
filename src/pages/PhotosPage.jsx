// pages/PhotosPage.jsx
import { useState } from "react";
import { FadeIn, Spade } from "../shared";
import { tomGalleries, tomHome, tomContact } from "../shared/tomGalleries";
import { tomCovers } from "../shared/tomCovers";
import GalleryModal from "../shared/GalleryModal";

const galleries = [
  {
    // Adam, 12/11/26: the Chester photos by @BjornBeckPhoto (Instagram), from his Drive folder
    // "LM vs Chester 12/04" (shared, anyone with the link). 138 photos, LM-1 to LM-138 in order.
    season: "2026-27",
    title: "LM vs Chester",
    date: "December 4, 2026",
    coverId: "1wQOHo-C-IFNCzWciB9xLvPjsaXcvEtT6",
    coverPos: "50% 30%",   // portrait shots: keep the heads in the wide card
    credit: { name: "@BjornBeckPhoto", url: "https://www.instagram.com/bjornbeckphoto" },   // Adam, 12/11/26
    ids: [
      "1lQ8tifwYfX3UZmSlFL4KVLfNHpr-hCEL","1W9By9FxK9xHgy8aS1LUdQVIcaml-7hUk","1Izf9NG6cmkHG38PvLV0KQPNYFkUtWJ8Y",
      "1Lb-MiSvngDwuOrirYd9ozz4_7n7SJCga","12cIruDFnrvv99PGmWin2e33tG2Np3mEp","1cCyXF0EoyeR8zIuvtW8lxN-fQIFieySP",
      "1EuSu7pw71U5JqMxOslBynYzmL4AP7i2t","1YtCm8hg9_S4SfKl0W-Nw-V7stPpoIsUi","1lFLiSB235-79dd7XB4CDu151_9wkU0tr",
      "1RK2eD8GoaIf6b8K7fHwKTEyZMxkWJFvY","1uvLjUMsYKkcJnBXvujEB8QxhzaBhQCLq","187XG6dy_chjWvOTcwJRu-P1HL3uHTI4U",
      "11Va6NxXl46YVDCy7sBP5-VhMiUgN9wJK","12Xd8A-0cUdE9L3B1sjVcVeiniY96RAC1","1GhQ434r3kyU9znpE-hDNnTlOK2g1mI36",
      "1OFrEfJOFYFqjvElggeV1vBQBiLseYtrz","1jvMqsSsNUymLr3QgmbY6XtCSi9G4qJpp","1skzWkiw5UHx-ZbUmxD8lL7-ymXEBH18S",
      "1PC1n7pLNxjoqykCfGaYPXnqVHKphszo0","1o-_4oGmT3G-T1Ui_dW4AckfIujb53wgs","1yh2tMTF-cYYXN37ujDCHkocNskzX9QOP",
      "1Xdqt1DxXoEeZZo_ZtJGC1zrYS850RoOz","1qqNwqeIxHF-209RefYm8qdOh4_ILHdsr","1fDEYWoJveakeYiZv0ix_6CLUnNkszWn2",
      "1cRo-rlwwgS-LmOSY-3vP4-NGsOYX_o--","1CjmkG8dT_fVRBqlnw4cZbOMNnalRBy3w","1BolarukSwzachc-jLoGlAuslTRTfdhsY",
      "13v9CoHd48ZW14NVjDkHZ1R9MzEUT2T3F","180o3s_mOdbTVaF0_10L7xoYcvBv2CRZc","1Y0VpXsWXZyt-bJSDBnnspxQFQN6U7KsD",
      "19UC3rvRbOFO-ZbmPuF7FpILnoYqsUAMz","19YA_jY_UmEKv0bu4DVDVrH6_lkXCBbVg","1inKx0KyFR4e378xJOxdriN0Q1PGl3_ZY",
      "1FaNxUvKB2OEWSGB2BNIAqeeO9XKIMKTJ","1ORu9TmH-_BbS5clwg0yd_B_NcDKZSfRz","1lEBwOvKOCMwulCpeKqDNpkTfUUGU1vZV",
      "1KdnUL2VdAdjskwLpjn1thU1ZYh2zvMw9","1JnckD-OmZFcfkwTwmFJtG4Ity9T9Z2jO","17CdbmfbRzRcWC5Ou_8KM_-NsLCtBS1AB",
      "19DtZ-d1dHcqCGjp_2vt5vBZAepZ-mBPQ","1mX8IllhCYONZqkj2Ec4EDeQdCLS46iUV","1l9H4L4HmY5Lbska9Q5c1vrhDvA2c_qlb",
      "1BBteB7LXtCy79psnDLXSC1nCDI2aUdJR","1rT-TkvF6_6BBygTa5-Wn-j2brnPCw1oH","1roCgt_nl3LM_6YvR0E4pBJmBuvBLYixj",
      "1YxEX5__rzg5uK4TlNVNR3WghgWA3STto","1KwbTeZjHo4q833Qh61B436r22vltTqsZ","1NOQD6Hmeh0m4UvPK3q0QhZvbaEuR2BZe",
      "1lo5z_ZelRiaI3V3uHPFad41wFdB4aHXO","1h0jm71NrJjs25uX5yCJJRT55ugGla_FM","13zooN7cJcs4SH9QhrdUam5zSaU8CzN4p",
      "1lqA6NdKTjv9BqZIYo8ZCfUzPbtGiiaF-","1H7lE-z54kVxetlfq6wlFNpB9YXyvc8e2","1TFGDmoV28dDBpfpEfaX5SBJqJKN9mm_S",
      "1TJvpn5xmIlZ-vIk5qv5t0z02OvmnusYw","1u-UeajHsgqjOBfBJb1CsUqAWDCgJxGmB","17jZf1FApvZC_RxSGhgCcJJDE_8GGhHRg",
      "1_hDvOtVgpc1ibKcZRr9Qjt1s_ioGwElm","1WGHEMaaG1IFUMWyAEoxSa4GHrH5fpYK5","12Be2p6xZ4lkcpr-VAeMiGMztm0g7NMhM",
      "1ckkLeZl1mTJiSzf1QUKIE-YOSluUwyk5","142W0XSalhmH82t-853PUcLfFtEOWC_LD","1U-sz4Gch6GS0nXWD8_bna3flOS8F15HR",
      "1i6_T78IGX1ruhO1TRqozNfDnOlkVsVoH","10N9rC2R6czZqKIbNVWckDz1wLNkiTabT","1B7Ur_RwIWyyMXcFzzh8sTcnfJS7r1qnz",
      "1_X8n5wA8j9Z76qQGvQTMT_LBywearYrV","1GaIrTsaZqYS0ogiVlmVTQnb9hzkCttMU","1XXNiI0Jjyl4hO8weIXAIG1CMHGJnJ3Yr",
      "1gy5l9lqlhphtcYvEzU0nxqKYRSFyGjTB","1M_vFhWlFnpDzhfgz5PVM0u2gUR5-NCon","1XKpEIe5EPchPbPeexkM0dgP3AEyGCNIA",
      "11uMd2-H4ohmCpPhDUsW5lW7RULOxM5gC","1RAGPe0g-OCmsjke-yt468RjtyKjQErNi","1r_V84SkYge5joePdN-lv5lpevr8SLeCp",
      "1qwetqNyQI90T9vavMhD2aJVR_vVh4VBW","1c7R5yf_Ror5U8btDEpnuwt-dwIHwD1Jw","1k6TTZ2wj8Xi-JmTJoNxfUl_WG3ZlPSyZ",
      "1oZ6wX5QEYWo1v95J082_62_rMKEMUG5J","1K89_9rh4YlnAOv7EpS_URlIwRHYBJ1nA","1HQYiwVcSFMlLkz6y1h3tRrICPBYhu466",
      "1BsTOE46aiSwgr9QFl06QCx2L_LGZaXoI","1YP45-817TLxi99OIRXyfk8rpbSIZydHO","1MRG9Z6uP3Kvzau40aNwVh96fFUoCpJvE",
      "16z7wc4rVy430fLibRhpt-ExlU7ytdVsF","15xV2HYZ2sCHM4ulBrNVeacJWfVo63mjr","14Vgr9zaJKP7Q3pth8WXEVdlFInUBJNEG",
      "15cnt4W1aYb1e5pmVHzXBeEcc0Kxv5VXR","10IuKEdRLS1_GZkvh-_fi0pTqPH8Vzcna","1pVQweeoR-AwC2DYGijKi_w_I7yYH93Nv",
      "1vO495YzcpxDmRsWVG9wyFEOgExREwWZg","1mDZgcyfO_ZO0UFVH6hYpREpInCXy_3Wf","1hRLuwpynhc6-GcPAx35yOFlo__MqkCl1",
      "1nYVI7AyLLLcRnjlpZ2VtYIP0fAS6fl_G","1bEUyWgYVhf0a5D6-x4RBK8iTJ1GKrmDr","17Lt26t6X6-LC8myGzgHvXF1LJ5H63uXy",
      "1zb9JzyO7lXzxRgWrY6lNkSHI-yIERBzt","1GYeqWe3l-mlqta5dW_elcs0kZWDe3MYB","1LNPFvpisaQdbjTh5J67Cg2E2HoUku09s",
      "1ou0AQY1GEMmd4T6Cbxfsdn-y9pUfd274","1-TJ4NAY-pmPlLPKgmrFegUGoSxzTfmL5","1I7l6ULoOuv3y7QB_WME_ylf9iNnfj4d4",
      "1ocHh3x1GT_yLPLg8wUgTaAnz0hylg9PE","1lm0o1YRb6JgcH-gVZcma06rzQ6u_bSmt","1L1TPQCZvPa0HEnvnv7BEPMNZsd8BPHpN",
      "1x4HfoQ8vpS-w235azsP-VWmYU33LE-79","1PaYLY9EvuY1y60b2FugIlBxtx0NLKTcD","1kpzzR2Iq5LiYX6Iy_Nbch_mzhlJDCxPa",
      "1D-qmwqMkBHYfD2fgCM3hrMbJDbKTmNeK","1xfPJRDk2RIRNofN4dvKx55jS8vWxpVDH","16O5tzu3PFneGBFS8OY4PXN90UsYisSq6",
      "1TI52UiNd-gqUU-hQKAqoBG5f1_cJt6UN","1OaJkPxQz7XqffKkHX5PpR9CfXnYNHPvr","1jGIuI9NGG3aG43esgYpCxZdiEItXZRbw",
      "1L74Wh9tuYb76KtEDux6R-g7WUr9-1QO-","1iSoLo9m1i2GSalOjszh01MwjPNrQrcOz","1JDb5WaGXCfvY2Z3fCGEGHmXQEWs7Jsfs",
      "1F1Ut-ov7pUMkCQvKIFNHUamEPaeCk0xQ","1rxEtst8QI1H2Vy-aNb2qZvCAo0W92BG6","1qef8ifwkYPK3eUPR504GOV0OMnzEPwQP",
      "1jGo_BQDwgoOR8OSM24LufAfxRX3zF1gm","1nrj2IdRR83aSLBMnfnzJ2qj6Y-ldLAQi","1jT7lfXA-Kw4eXcPnJANbvY1H3uZ9Thaf",
      "11QZZQetpmoG1F1Ofv1xfc8GBaWnXE_ll","1Nq0QtpMLWMrKhiOMAnMdGKgU-JXXfVrW","17QGsf-ZGAoW02oG7Xx-qoiqg79Hw7IKD",
      "1wQOHo-C-IFNCzWciB9xLvPjsaXcvEtT6","1Qy7BYeJOa11wrwDtyg8TWT69WzPlKeg4","17p4wKHZDrZ0dtXv1PpUR3Jf1PWo021DI",
      "1Xzzy8pbfkzB_YkJyxuGXLd96MKfBnnFo","1t2Pkdd4dEjOGHihIm3dAj3LYxRx9XQ-y","1Com8nFJhxzzJ0qJX0Bjn_pmI9um39lO3",
      "1hcYjKLOFUITpSXpJxaHRlzP3clNr41_J","1EGwV3-2YBGdBdshk9lsUY2ohrF7lurZ9","16S3rI_bIkF9M3cDFo326Tf1jL9KjpMUl",
      "1FD3ioVckL8ljeFBo-00h8h6HnDRmDinI","1t1d7M3iIsUuKuMJyiunoLJ-nRhRaId1F","144Exd8RZcHReYX-XWpRdchlptFPGHjs8",
    ],
  },
  {
    // Adam, 12/5/26: the Chester photos from his Drive folder "Lm vs Chester bb" (shared, anyone with the link).
    season: "2026-27",
    title: "LM vs Chester",
    date: "December 4, 2026",
    coverId: "1h2LABU2Ce14Bks7kKEANoiWIBvLxy5ij",
    coverPos: "50% 30%",   // portrait shots: keep the heads in the wide card
    credit: { name: "@nikiz.shots", url: "https://www.instagram.com/nikiz.shots" },   // Adam, 12/5/26
    ids: [
      "1ENp8QotHhyXGtK9NyskLFpELHXnE7yy_","1MoRohBqyLV27dYaa4u95zdOwNFY5SplJ","1xRH-CPVmeNsxaj982iqdpPx0Hp2MIo53",
      "1Zz1WkuuH_4ooJRHLyYRalpAuE2rnYO7h","1AVp5tmC2Wg22MMhAGVGCi63FDreWTuwb","1nJ36ZxRjR89hanXHEj8s-b6fq_NMLKbX",
      "1dR1ArMelmmBBFO8SFGWGvgBHF4cgl7a5","1cmqfnCqo9mO3PAHC1a99u3pqJUM6K2uM","1tToNaBnor2lzNrP1O2jBC9jyBLd7oRkA",
      "1abyczwk53nknBOZcmECZKa2sZHifvFMy","1sXTaXOmZ0hjnva0BlWjmWd-B4e1g1sRi","1m1XDHb2akil9hME0MHgC4alyoEOg8Y5j",
      "10GPMCS5euF-Lb1MQY41gaITfkiosmr9G","1GzDrsirULBaVALByMHfigKfdxfIwNUt0","1vuWAHqRDRvYWBpUMv0GGHJY3h37_PgrB",
      "16sg9ErssnNY9EWS_VNwfc_iSaSc0tmFb","1ixcY5RJJJPM1oPhSc81-BzZClH50k_zx","1WcZmxEsY1hldw9_L6qxoTXc54J6J6hYw",
      "1ZzZzGg37vAuMPj_Ur0cQxf9EfUy8o2ob","1nNISDTq6fmG-fCoHwGHgumrXA-wQYbzo","1Lxah02DqooFFUL2DOwke7EU-vrW7isyf",
      "17LjKVRXWoNYTSBpHzP8bemdwREDTJtLo","1ytlWmlY27BF6PyjspoYnGlnpawTksRJw","1SsKTtV1MSKJ9okYPYOXedpHZClRoWR8R",
      "1zCLcvnMCUUjb1Tg-G8WQOTN3_2V7eLer","1GJV8Efg26aWwlHHvjj9KDIOi1xNhmSRx","1h2LABU2Ce14Bks7kKEANoiWIBvLxy5ij",
      "1lybC_ORj2Nn11CYTHlkFkXwDyfzWRd0J","1YG3yoNC3apJTBHehwffWOsG8SlC_aYWJ","1fbZV9U9CqFTfknDfhZIqypA9as1eaTz8",
      "1IR3YMwvlrsGhjmCA7JhfcBMfg9E0AVfx","1NB3pDP6frEBRvs4QaHqNN_vAUaPowYtX","1Xs9gRdPViNfpis8F8V_p0T-wdKnfJAqf",
      "1a-SWgRWRlR7qvLqqC1Z4R0X6-L_VWFhG","1FF0tRTu3M5-C2lW4TukwO7UtQz558GMq","1OX3oYyjJaexSOjrdgai6rATdnm2o1fe8",
      "1CZr_Rd5DT_D8R1AFHEeOZep4_GV8yyyw","1Lz3Sq_aIZd62lhMrsnDNut9jYp7eRUYi","1e85uA0gyEbH__BGHPosTi-gpvLLyKoFz",
      "1CR_j0QZBxkrEAzDfNJC32hKwH2y-7iHL",
    ],
  },
  {
    season: "2025-26",
    title: "LM vs Conestoga",
    date: "January 28, 2026",
    coverId: "1Jk0yVNO5G48tm5JZdLAiTzglbpEGbfHM",
    ids: [
      "1Jk0yVNO5G48tm5JZdLAiTzglbpEGbfHM","19nHWLfxmN1Oasbt3PjCaBBOtbDkc4Qc2","1s8WJAe9PN2iKolWIc5BEGpG5Cnl8Q26L",
      "1eVEQIjksGWM2K4N3E1frUsPpE6YgF-hl","13lATB9I6Cv452ZAZBme9PuyMjYvGOJqY","1NNFvu0DN7NlmtZJPg0t9cfK1m-aY2KAQ",
      "1C58EBV8BsHc7qUyJ8zfVc9KWW8PW8bru","161RfOzf3GD8h-lQ4V56WmSKRvxH4l7SJ","1rvjpA_9BqjDZBHpsvH_hxaUWvSV7QbP_",
      "1opDl4s9BFxe7Qgbb2hDltU_dxOy2b0iC","1ZZydwVnwe8YqqwTTINCwddGhnmuGEbtv","1w2k2aHISet03QjrJgPLpNvOSH2fEn1Qz",
      "1FZaz0FGJkIltipxWDJFiAViwUHztsF_O","1j7DoHrduFDCZ_oJf1P6bZNbcocMnSsCZ","1GlUxcNptpfn8h7ePtST8QzXDTQSzF_Fl",
      "1kgr95Ov4ouj9NdwC3K_MShqVQp3TSN6U","18CXmRV9W6ZkJsyd62vyvwgdyAxLUtjwQ","1yF1oiDr6_T8UiS_L7T6vfzKYjf9wkRif",
      "1nMNA8gEPj9SI_XVGlCtlsueXJGzwntEo","1TIDUpFRrOru3XsLaX4TgllC9WC6XxMRJ","1F9XtweQenYsZvQUoUadDWev9QbAwyNI_",
      "1VU3ZuLiCS5zxsD4bx8wRJUlRiFyHz9Oq","1V1WAxwUf4Bc3CoFjR4URcoQxabuJfd1j","1c8HHIBzVhg7pfjaZw9f7T3iVI9oL_Z7R",
      "1PEK2jDDgWu7A_-izdiLilZ4xbpI06sNP","1uToiffl2xKwLEyQdt_MUm3TYE37Sxrav","1cVqgwMpCigd1mEpHLO8POHZT6kxFofVC",
      "1hLJECavHl-5-MX6Noa7JEfVTUN0D92eN","1IS5ZPrgrCaN_oLk5j4zUsAn4WtQCdW1u","1rtgFaUKM7APegvg46JdZzOsX-pDxEwB_",
      "1m9NgpznVL3qxObx0kibt4WMohzD6WRmo","1bTb0qexvTrHyXOmHgWaNRz_1UjAQtSQW","1OA8vIQN4fX6p5iSUbP8wIRWazjCmhjFe",
      "1wMDZfLhlrZQnTg0G7A38OTm5nv1M9kq-","10-xEjNdZJl8nN3rIgPGuGVELIH44UC6p","19Jvp51xS7omRH3eniIejnqiF0aplgU3I",
      "15xE6ZKsk6W0QMzR-NtB5N2DIOT1QrCu8","1kjerhMN7DkyXrSymHg98BgTHRQhXbd76","1hCzMZxqJDzFHJN9GuI6cZP1RJ8R_kM1F",
      "1vBeq_QPHf4yBmnAM7zVjEOyY5Xiby7UH","13Cx6ZP0wv6jAE4RcAZjSBqR6RycLq3Rw","1unYvZ7jB3IheOPwiX_pASss_NBHtYOYP",
      "1OChijwjFXGfWPP1wFgIt1lX1Vwqf91F8","1x8FOb-PyS2IBQHfCkbm0Y3aadFbgFhDU","1LNhThIpw-EqY92P2XP_PIpOnEEhxH4No",
      "1_Y0UrTfTup_QV8Ccr4YIDS4DcE6E1jC8","1KARyXO9P59n9NPmKufLXmp6ZnuK0IJvK","1he110z8wtBSJvA-536td7KffvMdRgRvU",
      "1Yv8YsQFOL9tmCMq6HHtusR4aziovAV7x","1rxUx0J7AHKkS-ZSsWeoUapF06YgtsveR",
    ],
  },
];

// Our own albums by season, newest first (each is a block above the photographers' galleries).
const ownSeasons = [...new Set(galleries.map((g) => g.season))];

const toUrl = (id) => `https://lh3.googleusercontent.com/d/${id}=s800`;

export default function PhotosPage() {
  const [openGallery, setOpenGallery] = useState(null);
  const [lightbox, setLightbox] = useState(null);
  const [album, setAlbum] = useState(null);

  return (
    <section id="photos" style={{ background: "#0a0005", padding: "120px 5% 100px" , position: "relative", overflow: "hidden" }}>
      <div className="ghost-word" style={{ top: 110, transform: "none", left: "auto", right: "-2%" }}>GALLERY</div>
      <div style={{ maxWidth: 1100, margin: "0 auto" }}>
        <FadeIn>
          <div className="section-label"><Spade size={14} color="#840036" /> Game Day</div>
          <h2 className="section-title">Photo<br /><span style={{ color: "var(--gold)" }}>Gallery</span></h2>
          <div className="divider" />
        </FadeIn>

        {/* Jump to a season */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 28 }}>
          {[...new Set([...galleries.map(g => g.season), ...tomGalleries.map(t => t.season)])].map(season => (
            <button key={season} onClick={() => document.getElementById(`photos-${season}`)?.scrollIntoView({ behavior: "smooth", block: "start" })} style={{
              fontFamily: "'Oswald', sans-serif", fontSize: 14, letterSpacing: 1, padding: "9px 16px", cursor: "pointer",
              color: "#fff", background: "rgba(132,0,54,0.25)", border: "1px solid rgba(201,164,74,0.4)", borderRadius: 8,
            }}
              onMouseEnter={e => { e.currentTarget.style.background = "rgba(132,0,54,0.55)"; }}
              onMouseLeave={e => { e.currentTarget.style.background = "rgba(132,0,54,0.25)"; }}>{season}</button>
          ))}
        </div>

        {/* Game galleries by Tom Weishaar: links out to his albums */}
        <div style={{ marginTop: 44 }}>
          <FadeIn>
            <h3 style={{ fontFamily: "'Oswald', sans-serif", fontSize: 13, letterSpacing: 4, color: "var(--gold)", textTransform: "uppercase", margin: "0 0 8px" }}>Game Galleries</h3>
            <p style={{ fontFamily: "'Source Sans 3', sans-serif", fontSize: 15, color: "rgba(255,255,255,0.6)", lineHeight: 1.7, maxWidth: 700, margin: "0 0 6px" }}>
              Every album opens right here. Most were shot by Tom Weishaar, who has been on the baseline at Aces games for years: {tomGalleries.length} of his albums, {Object.values(tomCovers).reduce((n, c) => n + c[0], 0).toLocaleString()} photos in all.
            </p>
            <p style={{ fontFamily: "'Source Sans 3', sans-serif", fontSize: 13.5, color: "rgba(255,255,255,0.45)", lineHeight: 1.6, margin: 0 }}>
              To book a shoot: {tomContact.name}, <a href={`mailto:${tomContact.email}`} style={{ color: "var(--gold)", textDecoration: "none" }}>{tomContact.email}</a>, {tomContact.phone}. <a href={tomHome} target="_blank" rel="noopener noreferrer" style={{ color: "var(--gold)", textDecoration: "none" }}>All of his Lower Merion albums ›</a>
            </p>
          </FadeIn>
          {ownSeasons.map(season => (
          <div key={season} id={`photos-${season}`} style={{ marginTop: 30, scrollMarginTop: 90 }}>
            <div style={{ fontFamily: "'Oswald', sans-serif", fontSize: 20, fontWeight: 600, color: "#fff", marginBottom: 10 }}>{season}</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: 10 }}>
              {galleries.map((gallery, gi) => gallery.season !== season ? null : (
                <button key={gi} onClick={() => setOpenGallery(openGallery === gi ? null : gi)} style={{
                  display: "flex", flexDirection: "column", textAlign: "left", font: "inherit", color: "inherit", padding: 0, cursor: "pointer", overflow: "hidden", height: "100%", width: "100%",
                  background: "rgba(255,255,255,0.03)", border: openGallery === gi ? "1px solid var(--gold)" : "1px solid rgba(255,255,255,0.08)", borderRadius: 12, transition: "transform 0.15s ease, border-color 0.15s ease",
                }}
                  onMouseEnter={e => { e.currentTarget.style.transform = "translateY(-2px)"; }}
                  onMouseLeave={e => { e.currentTarget.style.transform = "none"; }}>
                  <img src={toUrl(gallery.coverId)} alt="" loading="lazy" referrerPolicy="no-referrer" style={{ width: "100%", aspectRatio: "3 / 2", objectFit: "cover", objectPosition: gallery.coverPos || "50% 50%", display: "block", background: "#16000c" }} />
                  <div style={{ padding: "12px 14px 14px" }}>
                    <div style={{ fontFamily: "'Oswald', sans-serif", fontSize: 16, fontWeight: 600, color: "#fff", lineHeight: 1.25 }}>{gallery.title.replace(/^LM vs\.? /, "vs. ")}</div>
                    <div style={{ fontFamily: "'Source Sans 3', sans-serif", fontSize: 12.5, color: "rgba(255,255,255,0.5)", marginTop: 3 }}>{gallery.date} · {gallery.ids.length} photos</div>
                    {gallery.credit && <div style={{ fontFamily: "'Source Sans 3', sans-serif", fontSize: 12.5, color: "var(--gold)", marginTop: 3 }}>Photos by {gallery.credit.name}</div>}
                  </div>
                </button>
              ))}
            </div>
            {/* Expanded Gallery */}
        {openGallery !== null && galleries[openGallery].season === season && (
          <FadeIn>
            <div style={{ marginTop: 24, background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 16, padding: "28px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
                <div>
                  <div style={{ fontFamily: "'Oswald', sans-serif", fontSize: 18 }}>{galleries[openGallery].title}</div>
                  <div style={{ fontFamily: "'Source Sans 3', sans-serif", fontSize: 12, color: "rgba(255,255,255,0.4)", marginTop: 2 }}>{galleries[openGallery].date}</div>
                  {galleries[openGallery].credit && (
                    <div style={{ fontFamily: "'Source Sans 3', sans-serif", fontSize: 13, color: "rgba(255,255,255,0.6)", marginTop: 4 }}>
                      Photos by <a href={galleries[openGallery].credit.url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--gold)", textDecoration: "none", fontWeight: 600 }}>{galleries[openGallery].credit.name}</a>
                    </div>
                  )}
                </div>
                <button onClick={() => setOpenGallery(null)} style={{ background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", padding: "8px 20px", borderRadius: 6, cursor: "pointer", fontFamily: "'Source Sans 3', sans-serif", fontSize: 13 }}>Close ✕</button>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gap: 4 }}>
                {galleries[openGallery].ids.map((id, idx) => (
                  <div key={idx} onClick={() => setLightbox({ galleryIndex: openGallery, photoIndex: idx })} style={{ aspectRatio: "1", overflow: "hidden", cursor: "pointer", background: "#1a1a1a", borderRadius: 4 }}>
                    <img
                      src={toUrl(id)} loading="lazy" alt="" referrerPolicy="no-referrer"
                      style={{ width: "100%", height: "100%", objectFit: "cover", transition: "transform 0.3s ease" }}
                      onMouseEnter={e => e.target.style.transform = "scale(1.08)"}
                      onMouseLeave={e => e.target.style.transform = "scale(1)"}
                      onError={e => { e.target.style.display = "none"; }}
                    />
                  </div>
                ))}
              </div>
            </div>
          </FadeIn>
        )}

          </div>
          ))}

          {[...new Set(tomGalleries.map(t => t.season))].map(season => (
            <div key={season} id={`photos-${season}`} style={{ marginTop: 30, scrollMarginTop: 90 }}>
              <div style={{ fontFamily: "'Oswald', sans-serif", fontSize: 20, fontWeight: 600, color: "#fff", marginBottom: 10 }}>{season}</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: 10 }}>
                {tomGalleries.filter(t => t.season === season).map(t => {
                  const c = tomCovers[t.url.split("/").pop()];
                  return (
                    <button key={t.url} onClick={() => setAlbum(t)} style={{
                      display: "flex", flexDirection: "column", textAlign: "left", font: "inherit", color: "inherit", padding: 0, cursor: "pointer", overflow: "hidden", height: "100%", width: "100%",
                      background: "rgba(255,255,255,0.03)", border: t.tag ? "1px solid rgba(201,164,74,0.45)" : "1px solid rgba(255,255,255,0.08)", borderRadius: 12, transition: "transform 0.15s ease, border-color 0.15s ease",
                    }}
                      onMouseEnter={e => { e.currentTarget.style.transform = "translateY(-2px)"; e.currentTarget.style.borderColor = "rgba(201,164,74,0.8)"; }}
                      onMouseLeave={e => { e.currentTarget.style.transform = "none"; e.currentTarget.style.borderColor = t.tag ? "rgba(201,164,74,0.45)" : "rgba(255,255,255,0.08)"; }}>
                      {c && <img src={c[1]} alt="" loading="lazy" referrerPolicy="no-referrer" style={{ width: "100%", aspectRatio: "3 / 2", objectFit: "cover", display: "block", background: "#16000c" }} />}
                      <div style={{ padding: "12px 14px 14px", display: "flex", flexDirection: "column", flex: 1 }}>
                        {t.tag && <div style={{ fontFamily: "'Oswald', sans-serif", fontSize: 9.5, letterSpacing: 1.5, color: "var(--gold)", textTransform: "uppercase", marginBottom: 4 }}>{t.tag}</div>}
                        <div style={{ fontFamily: "'Oswald', sans-serif", fontSize: 16, fontWeight: 600, color: "#fff", lineHeight: 1.25 }}>{t.title}</div>
                        <div style={{ fontFamily: "'Source Sans 3', sans-serif", fontSize: 12.5, color: "rgba(255,255,255,0.5)", marginTop: 3 }}>{[t.date, c ? `${c[0]} photos` : ""].filter(Boolean).join(" · ")}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <GalleryModal album={album} onClose={() => setAlbum(null)} />

        {/* Lightbox */}
        {lightbox && (() => {
          const g = galleries[lightbox.galleryIndex];
          const id = g.ids[lightbox.photoIndex];
          const hasPrev = lightbox.photoIndex > 0;
          const hasNext = lightbox.photoIndex < g.ids.length - 1;
          return (
            <div onClick={() => setLightbox(null)} style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, background: "rgba(0,0,0,0.95)", zIndex: 10000, display: "flex", alignItems: "center", justifyContent: "center", cursor: "zoom-out" }}>
              <button onClick={() => setLightbox(null)} style={{ position: "absolute", top: 20, right: 20, background: "none", border: "none", color: "#fff", fontSize: 32, cursor: "pointer", zIndex: 10001, width: 44, height: 44 }}>✕</button>
              {hasPrev && (
                <button onClick={e => { e.stopPropagation(); setLightbox({...lightbox, photoIndex: lightbox.photoIndex - 1}); }} style={{ position: "absolute", left: 16, top: "50%", transform: "translateY(-50%)", background: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.2)", color: "#fff", fontSize: 28, cursor: "pointer", zIndex: 10001, borderRadius: "50%", width: 48, height: 48 }}>‹</button>
              )}
              <img src={toUrl(id)} onClick={e => e.stopPropagation()} referrerPolicy="no-referrer" style={{ maxWidth: "90vw", maxHeight: "90vh", objectFit: "contain", borderRadius: 4, cursor: "default", boxShadow: "0 0 80px rgba(0,0,0,0.8)" }} alt="" />
              {hasNext && (
                <button onClick={e => { e.stopPropagation(); setLightbox({...lightbox, photoIndex: lightbox.photoIndex + 1}); }} style={{ position: "absolute", right: 16, top: "50%", transform: "translateY(-50%)", background: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.2)", color: "#fff", fontSize: 28, cursor: "pointer", zIndex: 10001, borderRadius: "50%", width: 48, height: 48 }}>›</button>
              )}
              <div style={{ position: "absolute", bottom: 16, left: "50%", transform: "translateX(-50%)", fontFamily: "'Oswald', sans-serif", fontSize: 14, color: "rgba(255,255,255,0.5)" }}>
                {lightbox.photoIndex + 1} / {g.ids.length}
              </div>
            </div>
          );
        })()}
      </div>
    </section>
  );
}
