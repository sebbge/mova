use crate::geo::Point;
use crate::{Error, Result};

use std::fmt::Write as _;
use std::io::{Cursor, Write as _};

pub trait Row {
  const FILE: &'static str;
  const HEADER: &'static str;

  fn write(&self, out: &mut String);
}

#[derive(Default)]
pub struct Writer {
  files: Vec<(&'static str, String)>,
}
impl Writer {
  const REQUIRED: [(&'static str, &'static str); 5] = [
    (Agency::<'static>::FILE, Agency::<'static>::HEADER),
    (Stop::<'static>::FILE, Stop::<'static>::HEADER),
    (Route::<'static>::FILE, Route::<'static>::HEADER),
    (Trip::<'static>::FILE, Trip::<'static>::HEADER),
    (StopTime::<'static>::FILE, StopTime::<'static>::HEADER),
  ];

  pub fn add<R: Row>(&mut self, row: R) {
    let i = match self.files.iter().position(|(file, _)| *file == R::FILE) {
      Some(i) => i,
      None => {
        self.files.push((R::FILE, format!("{}\n", R::HEADER)));
        self.files.len() - 1
      }
    };
    row.write(&mut self.files[i].1);
  }

  pub fn finish(mut self) -> Result<Vec<u8>> {
    for (file, header) in Self::REQUIRED {
      if !self.files.iter().any(|(f, _)| *f == file) {
        self.files.push((file, format!("{header}\n")));
      }
    }
    let mut out = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for (file, body) in self.files {
      out.start_file(file, options).map_err(|e| Error::External(format!("{file}: {e}")))?;
      out.write_all(body.as_bytes()).map_err(|e| Error::External(format!("{file}: {e}")))?;
    }
    let cursor = out.finish().map_err(|e| Error::External(format!("couldn't close zip: {e}")))?;
    Ok(cursor.into_inner())
  }
}

// = ROWS

pub struct Agency<'a> {
  pub id: &'a str,
  pub name: &'a str,
  pub url: &'a str,
}
impl Agency<'_> {
  const TIMEZONE: &'static str = "America/Montevideo";
}
impl Row for Agency<'_> {
  const FILE: &'static str = "agency.txt";
  const HEADER: &'static str = "agency_id,agency_name,agency_url,agency_timezone";

  fn write(&self, out: &mut String) {
    let _ = writeln!(out, "{},{},{},{}", self.id, quote(self.name), self.url, Self::TIMEZONE);
  }
}

pub struct Stop<'a> {
  pub id: &'a str,
  pub name: &'a str,
  pub location: Point,
}
impl Row for Stop<'_> {
  const FILE: &'static str = "stops.txt";
  const HEADER: &'static str = "stop_id,stop_name,stop_lat,stop_lon";

  fn write(&self, out: &mut String) {
    let _ = writeln!(out, "{},{},{},{}", self.id, quote(self.name), self.location.lat, self.location.lng);
  }
}

pub struct Route<'a> {
  pub id: &'a str,
  pub agency: &'a str,
  pub short_name: &'a str,
  pub long_name: &'a str,
}
impl Row for Route<'_> {
  const FILE: &'static str = "routes.txt";
  const HEADER: &'static str = "route_id,agency_id,route_short_name,route_long_name,route_type";

  fn write(&self, out: &mut String) {
    let _ = writeln!(out, "{},{},{},{},3", self.id, self.agency, quote(self.short_name), quote(self.long_name));
  }
}

pub struct Service<'a> {
  pub id: &'a str,
  pub week: [bool; 7], // monday first
  pub start: &'a str,  // YYYYMMDD
  pub end: &'a str,    // YYYYMMDD
}
impl Row for Service<'_> {
  const FILE: &'static str = "calendar.txt";
  const HEADER: &'static str =
    "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date";

  fn write(&self, out: &mut String) {
    let week = self.week.map(|on| u8::from(on).to_string()).join(",");
    let _ = writeln!(out, "{},{week},{},{}", self.id, self.start, self.end);
  }
}

pub struct ShapePoint<'a> {
  pub shape: &'a str,
  pub location: Point,
  pub sequence: usize,
}
impl Row for ShapePoint<'_> {
  const FILE: &'static str = "shapes.txt";
  const HEADER: &'static str = "shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence";

  fn write(&self, out: &mut String) {
    let _ = writeln!(out, "{},{},{},{}", self.shape, self.location.lat, self.location.lng, self.sequence);
  }
}

pub struct Trip<'a> {
  pub id: &'a str,
  pub route: &'a str,
  pub service: &'a str,
  pub direction: u8,
  pub shape: Option<&'a str>,
  pub headsign: &'a str,
}
impl Row for Trip<'_> {
  const FILE: &'static str = "trips.txt";
  const HEADER: &'static str = "route_id,service_id,trip_id,direction_id,shape_id,trip_headsign";

  fn write(&self, out: &mut String) {
    let shape = self.shape.unwrap_or_default();
    let _ =
      writeln!(out, "{},{},{},{},{shape},{}", self.route, self.service, self.id, self.direction, quote(self.headsign));
  }
}

pub struct StopTime<'a> {
  pub trip: &'a str,
  pub stop: &'a str,
  pub time: Option<u32>, // s since midnight, None between timepoints
  pub sequence: usize,
}
impl Row for StopTime<'_> {
  const FILE: &'static str = "stop_times.txt";
  const HEADER: &'static str = "trip_id,arrival_time,departure_time,stop_id,stop_sequence";

  fn write(&self, out: &mut String) {
    let time = self.time.map(|s| format!("{:02}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60)).unwrap_or_default();
    let _ = writeln!(out, "{},{time},{time},{},{}", self.trip, self.stop, self.sequence);
  }
}

fn quote(s: &str) -> String {
  format!("\"{}\"", s.replace('"', "\"\""))
}

#[cfg(test)]
mod tests {
  use super::{Row, Stop, StopTime, Trip, Writer};
  use crate::geo::Point;

  use std::io::Read;

  #[test]
  fn writes_rows_and_required_files() {
    let mut feed = Writer::default();
    feed.add(StopTime { trip: "t1", stop: "s1", time: Some(25 * 3600 + 61), sequence: 0 });
    feed.add(Stop { id: "s1", name: "Plaza \"Artigas\"", location: Point { lat: -34.9, lng: -54.9 } });
    feed.add(StopTime { trip: "t1", stop: "s1", time: Some(0), sequence: 1 });
    feed.add(StopTime { trip: "t1", stop: "s1", time: None, sequence: 2 });

    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(feed.finish().unwrap())).unwrap();
    let mut text = |file: &str| {
      let mut s = String::new();
      zip.by_name(file).unwrap().read_to_string(&mut s).unwrap();
      s
    };
    assert_eq!(
      text("stop_times.txt"),
      "trip_id,arrival_time,departure_time,stop_id,stop_sequence\nt1,25:01:01,25:01:01,s1,0\nt1,00:00:00,00:00:00,s1,1\nt1,,,s1,2\n"
    );
    assert_eq!(text("stops.txt"), "stop_id,stop_name,stop_lat,stop_lon\ns1,\"Plaza \"\"Artigas\"\"\",-34.9,-54.9\n");
    assert_eq!(text("trips.txt"), format!("{}\n", Trip::HEADER));
  }
}
