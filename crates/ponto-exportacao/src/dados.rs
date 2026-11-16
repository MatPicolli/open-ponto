//! Leitura dos funcionários (com empresa, departamento, função e filtros) usada por todos os exportadores.

use rusqlite::{types::ValueRef, Connection};
use serde_json::Value;
use std::collections::HashMap;

/// Um funcionário com todas as colunas de `funcionarios` e alguns dados das tabelas ligadas,
/// tudo como texto ("" = nulo).
pub struct Func {
    pub id: i64,
    pub campos: HashMap<String, String>,
}

impl Func {
    pub fn get(&self, col: &str) -> &str {
        self.campos.get(col).map_or("", |s| s.as_str())
    }
}

/// Filtros comuns das telas de exportação.
#[derive(Default)]
pub struct Filtro {
    pub ids: Option<Vec<i64>>,
    pub empresa: Option<i64>,
    pub departamento: Option<i64>,
    pub horario: Option<i64>,
}

impl Filtro {
    pub fn de_args(args: &Value) -> Result<Filtro, String> {
        use ponto_core::modulo::arg_opc;
        Ok(Filtro {
            ids: arg_opc(args, "funcionario_ids")?,
            empresa: arg_opc(args, "empresa_id")?,
            departamento: arg_opc(args, "departamento_id")?,
            horario: arg_opc(args, "horario")?,
        })
    }
}

pub fn texto(v: ValueRef) -> String {
    match v {
        ValueRef::Null => String::new(),
        ValueRef::Integer(i) => i.to_string(),
        ValueRef::Real(r) => r.to_string(),
        ValueRef::Text(t) | ValueRef::Blob(t) => String::from_utf8_lossy(t).into_owned(),
    }
}

/// Funcionários visíveis que passam no filtro. Com `ids`, na ordem dos ids; senão por nome.
pub fn funcionarios(cn: &Connection, f: &Filtro) -> Result<Vec<Func>, String> {
    let mut sql = String::from(
        "SELECT f.*, e.n_folha AS emp_n_folha, e.cnpj AS emp_cnpj, d.dep_n_folha AS dep_n_folha, \
         d.descricao AS dep_descricao, fu.descricao AS fun_descricao, f1.codigo AS f1_codigo, f2.codigo AS f2_codigo \
         FROM funcionarios f LEFT JOIN empresas e ON e.id = f.empresa_id \
         LEFT JOIN departamentos d ON d.id = f.departamento_id LEFT JOIN funcoes fu ON fu.id = f.funcao_id \
         LEFT JOIN filtro1 f1 ON f1.id = f.filtro1_id LEFT JOIN filtro2 f2 ON f2.id = f.filtro2_id \
         WHERE f.invisivel = 0",
    );
    let mut ps: Vec<i64> = vec![];
    for (col, v) in [("f.empresa_id", f.empresa), ("f.departamento_id", f.departamento), ("f.horario_num", f.horario)] {
        if let Some(v) = v {
            sql += &format!(" AND {col} = ?");
            ps.push(v);
        }
    }
    sql += " ORDER BY f.nome, f.id";
    let mut st = cn.prepare(&sql).map_err(|e| e.to_string())?;
    let nomes: Vec<String> = st.column_names().iter().map(|s| s.to_string()).collect();
    let mut todos: Vec<Func> = st
        .query_map(rusqlite::params_from_iter(ps), |r| {
            let campos = nomes.iter().enumerate().map(|(i, n)| Ok((n.clone(), texto(r.get_ref(i)?)))).collect::<rusqlite::Result<_>>()?;
            Ok(Func { id: r.get("id")?, campos })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<_, _>>()
        .map_err(|e| e.to_string())?;
    if let Some(ids) = &f.ids {
        let mut por_id: HashMap<i64, Func> = todos.drain(..).map(|x| (x.id, x)).collect();
        todos = ids.iter().filter_map(|i| por_id.remove(i)).collect();
    }
    Ok(todos)
}
