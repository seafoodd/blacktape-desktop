#![allow(dead_code)]

mod bridge;
mod cfg_leak;
mod conditional;
mod consumer;
mod facade;
mod macro_only;
#[cfg(not(test))]
mod prod_provider;
mod provider;
#[cfg(test)]
mod test_provider;
