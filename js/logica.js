// Lógica pura del sistema de reservas: no toca el DOM ni el navegador,
// por eso se puede probar desde Node. En el navegador se carga con <script>.

const MENSAJES = {
  clienteVacio: 'Ingresá el nombre del cliente.',
  fechaPasada: 'La fecha de la reserva no puede estar en el pasado.',
  reservaSuperpuesta: 'Esa cancha ya tiene una reserva que se superpone con ese horario.',
  reservaRegistrada: 'Reserva registrada correctamente.'
};

const HORA_INICIO_NOCTURNA = 18;
const RECARGO_NOCTURNO = 5000;

// Única función que interpreta "HH:MM" como número de hora (antes estaba repetida 4 veces).
function horaANumero(hora) {
  return Number(hora.split(':')[0]);
}

// Patrón Strategy: cada política define su precio base; la regla de recargo
// nocturno y el cálculo total viven en un solo lugar.
class EstrategiaPrecio {
  constructor(precioBasePorHora) {
    this.precioBasePorHora = precioBasePorHora;
  }

  calcular(hora, duracion) {
    const recargo = horaANumero(hora) >= HORA_INICIO_NOCTURNA ? RECARGO_NOCTURNO : 0;
    return (this.precioBasePorHora + recargo) * Number(duracion);
  }
}

class PrecioDiaSemana extends EstrategiaPrecio {
  constructor() { super(15000); }
}

class PrecioFinDeSemana extends EstrategiaPrecio {
  constructor() { super(20000); }
}

const estrategiaDiaSemana = new PrecioDiaSemana();
const estrategiaFinDeSemana = new PrecioFinDeSemana();

function obtenerEstrategiaPrecio(fecha) {
  const dia = new Date(`${fecha}T12:00:00`).getDay();
  return dia === 0 || dia === 6
    ? estrategiaFinDeSemana
    : estrategiaDiaSemana;
}

function calcularPrecio(fecha, hora, duracion) {
  return obtenerEstrategiaPrecio(fecha).calcular(hora, duracion);
}

// Intervalo [inicio, fin) en horas enteras que ocupa una reserva.
function intervaloDeReserva(reserva) {
  const inicio = horaANumero(reserva.hora);
  return { inicio, fin: inicio + Number(reserva.duracion) };
}

function existeReservaSuperpuesta(reservas, nuevaReserva) {
  const nuevo = intervaloDeReserva(nuevaReserva);
  return reservas.some((reserva) => {
    if (reserva.cancha !== nuevaReserva.cancha || reserva.fecha !== nuevaReserva.fecha) return false;
    const existente = intervaloDeReserva(reserva);
    return nuevo.inicio < existente.fin && existente.inicio < nuevo.fin;
  });
}

// `hoy` se recibe como parámetro para poder probar con una fecha fija.
function esFechaPasada(fecha, hoy = new Date()) {
  const inicioDeHoy = new Date(hoy);
  inicioDeHoy.setHours(0, 0, 0, 0);
  return new Date(`${fecha}T00:00:00`) < inicioDeHoy;
}

// Devuelve el primer error { mensaje, campo } o null si la reserva es válida.
function validarReserva(reserva, reservas, hoy = new Date()) {
  if (!reserva.cliente) {
    return { mensaje: MENSAJES.clienteVacio, campo: 'cliente' };
  }
  if (esFechaPasada(reserva.fecha, hoy)) {
    return { mensaje: MENSAJES.fechaPasada, campo: 'fecha' };
  }
  if (existeReservaSuperpuesta(reservas, reserva)) {
    return { mensaje: MENSAJES.reservaSuperpuesta, campo: 'hora' };
  }
  return null;
}

// El almacenamiento (localStorage) se recibe como parámetro para poder reemplazarlo en las pruebas.
function crearRepositorioReservas(almacenamiento, clave) {
  return {
    cargar() {
      try {
        const guardadas = JSON.parse(almacenamiento.getItem(clave) || '[]');
        return Array.isArray(guardadas) ? guardadas : [];
      } catch {
        return [];
      }
    },
    guardar(reservas) {
      almacenamiento.setItem(clave, JSON.stringify(reservas));
    }
  };
}

if (typeof module !== 'undefined') {
  module.exports = {
    MENSAJES, calcularPrecio, existeReservaSuperpuesta, esFechaPasada,
    validarReserva, crearRepositorioReservas
  };
}
