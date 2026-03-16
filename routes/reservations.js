var express = require('express');
var router = express.Router();
let mongoose = require('mongoose');
let { checkLogin, checkRole } = require('../utils/authHandler.js')
let reservationModel = require('../schemas/reservations')
let cartModel = require('../schemas/cart')
let inventoryModel = require('../schemas/inventories')
let productModel = require('../schemas/products')

router.get('/', checkLogin, async function (req, res, next) {
    let userId = req.userId;
    let reservations = await reservationModel.find({
        user: userId
    }).populate({
        path: 'items.product',
        select: 'title'
    })
    res.send(reservations)
})

router.get('/:id', checkLogin, async function (req, res, next) {
    let userId = req.userId;
    let reservationId = req.params.id;
    let reservation = await reservationModel.findOne({
        _id: reservationId,
        user: userId
    }).populate({
        path: 'items.product',
        select: 'title'
    })
    if (!reservation) {
        return res.status(404).send({
            message: "Reservation not found"
        })
    }
    res.send(reservation)
})

router.post('/reserveACart', checkLogin, async function (req, res, next) {
    let session = await mongoose.startSession();
    session.startTransaction();
    try {
        let userId = req.userId;
        let cart = await cartModel.findOne({
            user: userId
        }).session(session);
        if (!cart || cart.items.length === 0) {
            await session.abortTransaction();
            return res.status(404).send({
                message: "Cart is empty"
            })
        }

        let totalAmount = 0;
        let reservationItems = [];
        
        for (let item of cart.items) {
            let product = await productModel.findById(item.product).session(session);
            let inventory = await inventoryModel.findOne({
                product: item.product
            }).session(session);
            
            if (!product || !inventory) {
                await session.abortTransaction();
                return res.status(404).send({
                    message: "Product not found"
                })
            }
            
            if (inventory.stock < item.quantity) {
                await session.abortTransaction();
                return res.status(400).send({
                    message: "Not enough stock for " + product.title
                })
            }

            let subtotal = product.price * item.quantity;
            totalAmount += subtotal;
            
            reservationItems.push({
                product: item.product,
                quantity: item.quantity,
                price: product.price,
                subtotal: subtotal
            });
            
            inventory.reserved += item.quantity;
            inventory.stock -= item.quantity;
            await inventory.save({session});
        }

        let reservation = new reservationModel({
            user: userId,
            items: reservationItems,
            totalAmount: totalAmount,
            status: "actived",
            ExpiredAt: new Date(Date.now() + 15 * 60 * 1000)
        });
        
        await reservation.save({session});
        
        cart.items = [];
        await cart.save({session});
        
        await session.commitTransaction();
        res.send(reservation)
    } catch (error) {
        await session.abortTransaction();
        res.status(500).send({
            message: error.message
        })
    } finally {
        session.endSession();
    }
})

router.post('/reserveItems', checkLogin, async function (req, res, next) {
    let session = await mongoose.startSession();
    session.startTransaction();
    try {
        let userId = req.userId;
        let { items } = req.body;
        
        if (!items || items.length === 0) {
            await session.abortTransaction();
            return res.status(400).send({
                message: "Items is required"
            })
        }

        let totalAmount = 0;
        let reservationItems = [];
        
        for (let item of items) {
            let product = await productModel.findById(item.product).session(session);
            let inventory = await inventoryModel.findOne({
                product: item.product
            }).session(session);
            
            if (!product || !inventory) {
                await session.abortTransaction();
                return res.status(404).send({
                    message: "Product not found"
                })
            }
            
            if (inventory.stock < item.quantity) {
                await session.abortTransaction();
                return res.status(400).send({
                    message: "Not enough stock for " + product.title
                })
            }

            let subtotal = product.price * item.quantity;
            totalAmount += subtotal;
            
            reservationItems.push({
                product: item.product,
                quantity: item.quantity,
                price: product.price,
                subtotal: subtotal
            });
            
            inventory.reserved += item.quantity;
            inventory.stock -= item.quantity;
            await inventory.save({session});
        }

        let reservation = new reservationModel({
            user: userId,
            items: reservationItems,
            totalAmount: totalAmount,
            status: "actived",
            ExpiredAt: new Date(Date.now() + 15 * 60 * 1000)
        });
        
        await reservation.save({session});
        
        await session.commitTransaction();
        res.send(reservation)
    } catch (error) {
        await session.abortTransaction();
        res.status(500).send({
            message: error.message
        })
    } finally {
        session.endSession();
    }
})

router.post('/cancelReserve/:id', checkLogin, async function (req, res, next) {
    let session = await mongoose.startSession();
    session.startTransaction();
    try {
        let userId = req.userId;
        let reservationId = req.params.id;
        
        let reservation = await reservationModel.findOne({
            _id: reservationId,
            user: userId
        }).session(session);
        
        if (!reservation) {
            await session.abortTransaction();
            return res.status(404).send({
                message: "Reservation not found"
            })
        }

        if (reservation.status === "cancelled") {
            await session.abortTransaction();
            return res.status(400).send({
                message: "Reservation is already cancelled"
            })
        }

        for (let item of reservation.items) {
            let inventory = await inventoryModel.findOne({
                product: item.product
            }).session(session);
            
            if (inventory) {
                inventory.reserved -= item.quantity;
                inventory.stock += item.quantity;
                await inventory.save({session});
            }
        }

        reservation.status = "cancelled";
        await reservation.save({session});
        
        await session.commitTransaction();
        res.send(reservation)
    } catch (error) {
        await session.abortTransaction();
        res.status(500).send({
            message: error.message
        })
    } finally {
        session.endSession();
    }
})

module.exports = router;
