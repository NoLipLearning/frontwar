/**
 * Made-up names for generals with nobody on record (data/history/commanders_1936.csv): the simulation
 * leaves their name empty, and the interface gives each a name that fits the country. The same army of
 * the same country always gets the same name, so nothing needs saving.
 */

/** Two lists, joined in order: given name then surname (Chinese and Korean: surname then given name). */
type Pool = [string, string];

const POOLS: Record<string, Pool> = {
  english: ['Arthur Edward George Harold Walter Frederick Reginald Herbert Cecil Stanley Percy Leonard', 'Ashby Barlow Carver Dunmore Ellery Fairclough Garrick Hadley Ingram Kendrick Lathom Merritt Norcott Pemberton Radley Stroud'],
  french: ['Antoine Bernard Claude Edmond Fernand Gaston Henri Lucien Marcel Raymond', 'Aubert Bellanger Chauvet Delorme Fabron Garnier Jourdain Lacombe Marchand Noiret Perrault Roussel Sabatier Vasseur'],
  german: ['Albrecht Bruno Dietrich Ernst Friedrich Hans Konrad Otto Ulrich Werner', 'Amsel Brenner Dahlke Eberlein Falkner Grunwald Haberland Kessler Lindner Meissner Oberholt Reinhardt Seidel Vogt'],
  italian: ['Aldo Carlo Emilio Enrico Giorgio Luigi Mario Paolo Renato Vittorio', 'Arnaldi Bellini Carbone Damiani Ferrante Gallo Lombardi Marchesi Orsini Pellegrino Rinaldi Sartori Tosetti Valentini'],
  spanish: ['Alejandro Carlos Eduardo Félix Ignacio Joaquín Manuel Rafael Ramón Tomás', 'Aguirre Benavides Cárdenas Delgado Escobar Figueroa Herrera Ibarra Montoya Navarro Olmedo Quiroga Salazar Villanueva'],
  portuguese: ['Afonso Alberto Augusto Duarte Henrique Joaquim Luís Rodrigo', 'Albuquerque Barreto Cardoso Falcão Lacerda Magalhães Nogueira Pimentel Queirós Sampaio Teixeira Valadares'],
  nordic: ['Anders Arvid Björn Erik Gunnar Harald Ivar Knut Olav Sven', 'Ahlgren Bergström Dahl Eklund Friis Haugen Lindqvist Møller Nyström Rask Sandberg Thorsen Vinter Westergaard'],
  dutch: ['Adriaan Cornelis Dirk Hendrik Jan Maarten Pieter Willem', 'Bakhuizen de_Graaf Hoekstra Kuiper van_Leeuwen Mulder Oosterhuis Peeters Roelofs Smeets Terpstra Verbeek'],
  slavic: ['Bogdan Dragan Jaroslav Josef Milan Miroslav Petar Stanislav Vladimir Zdenko', 'Babić Cerný Dobrev Horak Jelić Kovač Lukáš Marković Novotný Pavlov Sedlák Stoyanov Vuković Zeman'],
  baltic: ['Andris Jonas Juris Kazys Mart Rein Vytautas Voldemar', 'Ābele Kalnins Kask Liepa Ozols Petrauskas Saar Tamm Urbonas Vaitkus Zariņš Žukauskas'],
  russian: ['Aleksandr Boris Grigory Ivan Mikhail Nikolai Pavel Sergei', 'Alexeyev Belov Dorokhov Gromov Kirillov Lebedev Morozov Orlov Panin Safonov Tikhonov Zaitsev'],
  romanian: ['Alexandru Constantin Dumitru Gheorghe Ion Mihai Nicolae Vasile', 'Albescu Barbu Ciobanu Dragomir Enache Florescu Lupu Moldovan Neagu Stancu Tudose Voicu'],
  hungarian: ['András Béla Ferenc Gyula István József László Zoltán', 'Balogh Csizmár Dobos Fekete Halász Kertész Lantos Molnár Pintér Somogyi Török Varga'],
  greek: ['Andreas Christos Dimitrios Georgios Konstantinos Nikolaos Panagiotis Stylianos', 'Alexiou Dimou Economou Gerakis Kallergis Lazaridis Makris Nikolaidis Petridis Rallis Sideris Vlachos'],
  turkish: ['Ahmet Cemal Hasan Kemal Mehmet Mustafa Rıza Salih', 'Akın Bayram Demir Erkin Güneş Karaca Özkan Polat Sönmez Tekin Uysal Yıldız'],
  arabic: ['Abdullah Ahmed Ali Hassan Ibrahim Khalid Mahmoud Yusuf', 'al-Amiri al-Bakri al-Dawoud al-Farouqi al-Hashimi al-Jabri al-Khatib al-Masri al-Nouri al-Rashid al-Sayed al-Tamimi'],
  persian: ['Ahmad Bahram Farhad Hossein Javad Mahmud Reza Sadegh', 'Afshar Bahrami Daneshvar Ebrahimi Farzaneh Karimi Mansouri Nazari Rahimi Shirazi Tehrani Zand'],
  indian: ['Ajit Balwant Harbans Jaswant Mohinder Rajinder Satish Vikram', 'Bhatia Chaudhuri Dhillon Gill Khanna Menon Nair Rao Sandhu Sharma Thapar Verma'],
  chinese: ['Wang Li Zhang Liu Chen Yang Zhao Huang Zhou Wu', 'Zhiyuan Guodong Wenhai Shaoqing Jianzhong Mingde Yaoting Hongwei Dechang Ruilin Xianzhou Boyan'],
  japanese: ['Akira Hideo Isamu Kenji Masao Shigeru Takeshi Yoshio', 'Arakawa Fujimoto Hoshino Ishikawa Kuroda Matsuda Nakano Ogawa Sakamoto Takagi Ueno Yamane'],
  korean: ['Kim Lee Park Choi Jung Kang Cho Yoon', 'Byung-ho Dong-wook Jae-min Min-soo Sang-chul Seung-il Tae-yang Young-ho Chang-sik Hyun-woo Ki-tae Won-sik'],
  southeast: ['Anan Bao Chai Duc Minh Prasert Somchai Thanh', 'Boonmee Chanthara Hoang Kittisak Nguyen Phan Rattana Saelim Sok Tran Vong Wiratma'],
  african: ['Abebe Kebede Kofi Moussa Sekou Tesfaye Yohannes Amadou', 'Bekele Diallo Gebre Keita Mensah Mengistu Ndiaye Okafor Tadesse Toure Wolde Traore'],
};

const GROUPS: Record<string, string> = {
  english: 'GBR USA CAN AUS NZL ZAF IRL JAM TTO BHS BRB',
  french: 'FRA BEL LUX CHE HTI',
  german: 'DEU AUT LIE',
  italian: 'ITA',
  spanish: 'ESP ARG BOL CHL COL CRI CUB DOM ECU GTM HND MEX NIC PAN PER PRY SLV URY VEN',
  portuguese: 'PRT BRA',
  nordic: 'DNK NOR SWE FIN ISL FRO',
  dutch: 'NLD',
  slavic: 'POL CSK YUG BGR ALB',
  baltic: 'EST LVA LTU',
  russian: 'SUN MNG TAN KAB',
  romanian: 'ROU',
  hungarian: 'HUN',
  greek: 'GRC CYP',
  turkish: 'TUR',
  arabic: 'EGY IRQ SAU YEM OMN SYR LBN JOR PSX LBY DZA TUN MAR SDN ARE KWT QAT BHR',
  persian: 'IRN AFG',
  indian: 'IND PAK BGD LKA NPL BTN MMR',
  chinese: 'CHN XCC XMC TWN HKG',
  japanese: 'JPN',
  korean: 'KOR PRK',
  southeast: 'THA VNM KHM LAO IDN MYS PHL SGP',
  african: 'ETH LBR NGA GHA SEN MLI KEN SOM SOL ERI',
};

const groupOf = new Map(Object.entries(GROUPS).flatMap(([group, ids]) => ids.split(' ').map((id) => [id, group] as const)));

/** The made-up name of the general of a country's nth army. A civil war's rebels (`_R`) draw from the same country. */
export function madeUpGeneral(country: string, army: number): string {
  const home = country.replace(/_R$/, '');
  const group = groupOf.get(home) ?? 'english';
  const [first, last] = POOLS[group]!.map((words) => words.split(' ').map((w) => w.replace('_', ' '))) as [string[], string[]];
  let h = country === home ? 0 : 7;
  for (let i = 0; i < home.length; i++) h = (h * 31 + home.charCodeAt(i)) >>> 0;
  const a = first[(h + army * 3 + Math.floor(army / first.length)) % first.length]!;
  const b = last[(h + army) % last.length]!;
  return `${a} ${b}`;
}
